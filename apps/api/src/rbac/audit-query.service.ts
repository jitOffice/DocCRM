import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { AuditLogItem, PaginatedData } from '@doccrm/shared';
import { In, Repository } from 'typeorm';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { UserEntity } from '../database/entities/user.entity';
import type { AuditLogQueryDto } from './dto/audit.dto';

@Injectable()
export class AuditQueryService {
  constructor(
    @InjectRepository(OperationLogEntity)
    private readonly logRepository: Repository<OperationLogEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
  ) {}

  async list(query: AuditLogQueryDto): Promise<PaginatedData<AuditLogItem>> {
    const queryBuilder = this.logRepository.createQueryBuilder('log');

    if (query.action) {
      queryBuilder.andWhere('log.action LIKE :actionPrefix', {
        actionPrefix: `${query.action}%`,
      });
    }

    if (query.result) {
      queryBuilder.andWhere('log.result = :result', { result: query.result });
    }

    if (query.userId) {
      queryBuilder.andWhere('log.userId = :userId', { userId: query.userId });
    }

    if (query.resourceType) {
      queryBuilder.andWhere('log.resourceType = :resourceType', {
        resourceType: query.resourceType,
      });
    }

    if (query.resourceId) {
      queryBuilder.andWhere('log.resourceId = :resourceId', { resourceId: query.resourceId });
    }

    if (query.keyword) {
      queryBuilder.andWhere(
        '(log.action LIKE :keyword OR log.summary LIKE :keyword OR log.traceId LIKE :keyword)',
        { keyword: `%${query.keyword.trim()}%` },
      );
    }

    if (query.from) {
      queryBuilder.andWhere('log.createdAt >= :from', { from: this.parseDate(query.from, false) });
    }

    if (query.to) {
      queryBuilder.andWhere('log.createdAt <= :to', { to: this.parseDate(query.to, true) });
    }

    const [logs, total] = await queryBuilder
      .orderBy('log.createdAt', 'DESC')
      .addOrderBy('log.id', 'DESC')
      .skip((query.page - 1) * query.pageSize)
      .take(query.pageSize)
      .getManyAndCount();

    const actorIds = [...new Set(logs.map((log) => log.userId).filter(Boolean))] as string[];
    const actors =
      actorIds.length > 0
        ? await this.userRepository.find({
            where: { id: In(actorIds) },
            select: { id: true, displayName: true, email: true },
          })
        : [];
    const actorById = new Map(actors.map((actor) => [actor.id, actor]));

    return {
      items: logs.map((log) => {
        const actor = log.userId ? actorById.get(log.userId) : undefined;

        return {
          id: log.id,
          action: log.action,
          result: log.result,
          summary: log.summary,
          actor: actor
            ? { id: actor.id, displayName: actor.displayName, email: actor.email }
            : null,
          resourceType: log.resourceType,
          resourceId: log.resourceId,
          ip: log.ip,
          traceId: log.traceId,
          metadata: log.metadata,
          createdAt: log.createdAt.toISOString(),
        };
      }),
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.ceil(total / query.pageSize),
    };
  }

  private parseDate(value: string, endOfDay: boolean): Date {
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
    const date = dateOnly
      ? new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`)
      : new Date(value);

    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException('时间筛选格式不正确');
    }

    return date;
  }
}
