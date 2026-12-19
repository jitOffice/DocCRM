import { LocalDocumentEntity } from '../documents/local-document.entity';
import { Logger } from '@nestjs/common';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, IsNull } from 'typeorm';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile, readdir, stat } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { documentFormat } from '../documents/document-parser';
import { TicketService } from './ticket.service';
import { ServiceTicketEntity, ServiceTicketAttachmentEntity as Attachment } from './ticket.entity';
import type { TicketReasonDto } from './ticket.dto';
export const TICKET_ATTACHMENT_LIMIT = 10 * 1024 * 1024;
@Injectable()
export class TicketAttachmentsService {
  private readonly logger = new Logger(TicketAttachmentsService.name);
  private readonly directory: string;
  constructor(
    private readonly db: DataSource,
    private readonly tickets: TicketService,
    config: ConfigService,
  ) {
    this.directory = resolve(
      config.get<string>('TICKET_STORAGE_DIR') ||
        resolve(__dirname, '../../../../var/ticket-attachments'),
    );
  }
  private path(id: string) {
    if (!/^[a-f0-9-]{36}$/i.test(id)) throw new BadRequestException('附件标识无效');
    return resolve(this.directory, id + '.bin');
  }
  private validate(file: { originalname: string; buffer: Buffer } | undefined) {
    if (!file?.buffer?.length || file.buffer.length > TICKET_ATTACHMENT_LIMIT)
      throw new BadRequestException('请选择不超过 10 MB 的附件');
    const name = file.originalname.normalize('NFKC').split(/[\\/]/).at(-1)!.trim();
    if (
      !name ||
      name.length > 191 ||
      [...name].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
    )
      throw new BadRequestException('附件名称无效');
    const ext = extname(name).toLowerCase();
    let valid = false;
    if (['.txt', '.docx', '.xlsx'].includes(ext)) {
      try {
        documentFormat(name, file.buffer);
        valid = true;
      } catch {
        valid = false;
      }
    }
    if (ext === '.pdf') valid = file.buffer.subarray(0, 5).toString() === '%PDF-';
    if (ext === '.png')
      valid = file.buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    if (['.jpg', '.jpeg'].includes(ext))
      valid =
        file.buffer[0] === 255 &&
        file.buffer[1] === 216 &&
        file.buffer.at(-2) === 255 &&
        file.buffer.at(-1) === 217;
    if (!valid)
      throw new BadRequestException('仅支持内容与格式一致的 TXT、DOCX、XLSX、PDF、PNG、JPEG 附件');
    return { name, buffer: file.buffer };
  }
  async list(ticketId: string, user: string) {
    await this.tickets.get(ticketId, user);
    return {
      items: await this.db
        .getRepository(Attachment)
        .find({ where: { ticketId, deletedAt: IsNull() }, order: { createdAt: 'DESC' } }),
    };
  }
  async upload(
    ticketId: string,
    dto: TicketReasonDto,
    file: { originalname: string; buffer: Buffer } | undefined,
    user: string,
  ) {
    await this.tickets.get(ticketId, user);
    const input = this.validate(file);
    const id = randomUUID();
    await mkdir(this.directory, { recursive: true });
    await writeFile(this.path(id), input.buffer, { flag: 'wx', mode: 0o600 });
    try {
      return await this.db.transaction(async (m) => {
        const ticket = await this.tickets.lock(
          m,
          ticketId,
          user,
          'update',
          dto.expectedVersion,
          true,
        );
        const row = Object.assign(new Attachment(), {
          id,
          ticketId,
          uploadedBy: user,
          originalName: input.name,
          byteSize: input.buffer.length,
          sha256: createHash('sha256').update(input.buffer).digest('hex'),
          deletedAt: null,
        });
        await m.getRepository(Attachment).save(row);
        ticket.version++;
        await m.getRepository(ServiceTicketEntity).save(ticket);
        await this.tickets.record(m, ticket, user, 'ATTACHMENT_ADDED', dto.reason, {
          attachmentId: id,
          name: input.name,
        });
        return row;
      });
    } catch (error) {
      await rm(this.path(id), { force: true });
      throw error;
    }
  }
  async download(ticketId: string, id: string, user: string) {
    await this.tickets.get(ticketId, user);
    const row = await this.db
      .getRepository(Attachment)
      .findOneBy({ id, ticketId, deletedAt: IsNull() });
    if (!row) throw new NotFoundException('附件不存在');
    let buffer: Buffer;
    try {
      buffer = await readFile(this.path(id));
    } catch {
      throw new ServiceUnavailableException('附件文件暂时不可用');
    }
    if (createHash('sha256').update(buffer).digest('hex') !== row.sha256)
      throw new ServiceUnavailableException('附件完整性校验失败');
    return { row, buffer };
  }
  async remove(ticketId: string, id: string, dto: TicketReasonDto, user: string) {
    await this.db.transaction(async (m) => {
      const ticket = await this.tickets.lock(
        m,
        ticketId,
        user,
        'update',
        dto.expectedVersion,
        true,
      );
      const row = await m.getRepository(Attachment).findOne({
        where: { id, ticketId, deletedAt: IsNull() },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row) throw new NotFoundException('附件不存在');
      row.deletedAt = new Date();
      await m.getRepository(Attachment).save(row);
      ticket.version++;
      await m.getRepository(ServiceTicketEntity).save(ticket);
      await this.tickets.record(m, ticket, user, 'ATTACHMENT_REMOVED', dto.reason, {
        attachmentId: id,
      });
    });
    // The delete transaction has committed. Cleanup failures are retried by Bull.
    try {
      await this.cleanup();
    } catch {
      this.logger.warn('附件已移除，文件清理由后台重试');
    }
    return { id };
  }
  // Only this service writes UUID.bin in its private directory. Active rows are never
  // purged. Tombstones and audit records remain after the bytes have been removed.
  async cleanup() {
    const rows = await this.db
      .getRepository(Attachment)
      .createQueryBuilder('a')
      .where('a.deletedAt IS NOT NULL')
      .andWhere(
        "NOT EXISTS(SELECT 1 FROM sys_operation_log l WHERE l.action='ticket.attachment_purged' AND l.resource_id=a.id AND l.result='SUCCESS')",
      )
      .orderBy('a.deletedAt', 'ASC')
      .addOrderBy('a.id', 'ASC')
      .take(100)
      .getMany();
    let failures = 0;
    for (const candidate of rows) {
      try {
        await this.db.transaction(async (m) => {
          const row = await m
            .getRepository(Attachment)
            .findOne({ where: { id: candidate.id }, lock: { mode: 'pessimistic_write' } });
          if (!row?.deletedAt) return;
          if (
            await m.getRepository(OperationLogEntity).existsBy({
              action: 'ticket.attachment_purged',
              resourceId: row.id,
              result: 'SUCCESS',
            })
          )
            return;
          if (await m.getRepository(LocalDocumentEntity).existsBy({ id: row.id }))
            throw new Error('附件仍被其他业务引用');
          await rm(this.path(row.id), { force: true });
          await m.getRepository(OperationLogEntity).save(
            Object.assign(new OperationLogEntity(), {
              userId: null,
              action: 'ticket.attachment_purged',
              resourceType: 'ticket_attachment',
              resourceId: row.id,
              result: 'SUCCESS',
              summary: '已清理被删除的工单附件',
              metadata: { ticketId: row.ticketId, sha256: row.sha256 },
            }),
          );
        });
      } catch (error) {
        failures++;
        this.logger.error(
          '工单附件清理失败，将自动重试',
          error instanceof Error ? error.stack : String(error),
        );
        await this.db.getRepository(OperationLogEntity).save(
          Object.assign(new OperationLogEntity(), {
            userId: null,
            action: 'ticket.attachment_cleanup_failed',
            resourceType: 'ticket_attachment',
            resourceId: candidate.id,
            result: 'FAILURE',
            summary: '工单附件清理失败，等待重试',
            metadata: { ticketId: candidate.ticketId },
          }),
        );
      }
    }
    // Recover uploads interrupted before their DB transaction committed, after a
    // 24-hour grace period. Recheck the reference inside the transaction before unlink.
    await mkdir(this.directory, { recursive: true });
    for (const file of await readdir(this.directory, { withFileTypes: true })) {
      if (!file.isFile() || !/^[a-f0-9-]{36}\.bin$/i.test(file.name)) continue;
      const id = file.name.slice(0, -4),
        path = this.path(id);
      try {
        const info = await stat(path);
        if (info.mtimeMs > Date.now() - 86400000) continue;
        await this.db.transaction(async (m) => {
          if (await m.getRepository(Attachment).existsBy({ id })) return;
          if (await m.getRepository(LocalDocumentEntity).existsBy({ id })) return;
          await rm(path, { force: true });
          if (
            !(await m.getRepository(OperationLogEntity).existsBy({
              action: 'ticket.attachment_orphan_purged',
              resourceId: id,
              result: 'SUCCESS',
            }))
          )
            await m.getRepository(OperationLogEntity).save(
              Object.assign(new OperationLogEntity(), {
                userId: null,
                action: 'ticket.attachment_orphan_purged',
                resourceType: 'ticket_attachment',
                resourceId: id,
                result: 'SUCCESS',
                summary: '清理过期且未关联业务的工单上传文件',
                metadata: null,
              }),
            );
        });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        failures++;
        this.logger.error(
          '未关联工单附件清理失败，将自动重试',
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    if (failures) throw new Error('工单附件清理部分失败，等待重试');
    return { checked: rows.length };
  }
}
