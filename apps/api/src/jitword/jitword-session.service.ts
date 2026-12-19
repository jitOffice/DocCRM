import {
  ConflictException,
  Injectable,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { In, IsNull, DataSource, type EntityManager, type FindOptionsWhere } from 'typeorm';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { QueueService } from '../queue/queue.module';
import { JitwordClient, type AuthorizedDocumentGrant } from './jitword.client';
import { JitwordSessionEntity } from './jitword-session.entity';

export interface CreateJitwordSessionInput extends Omit<AuthorizedDocumentGrant, 'canEdit'> {
  bindingId: string;
  businessType:
    'lead' | 'customer' | 'opportunity' | 'contract' | 'ticket' | 'delivery' | 'success';
  businessId: string;
  authorize: () => Promise<'READ' | 'EDIT'>;
}

@Injectable()
export class JitwordSessionService implements OnModuleInit {
  constructor(
    private readonly db: DataSource,
    private readonly client: JitwordClient,
    private readonly queue: QueueService,
  ) {}

  async status() {
    const status = this.client.status();
    if (!status.ticketIssuanceEnabled) return status;
    if (!(await this.hasSessionStore())) {
      return {
        ...status,
        status: 'MIGRATION_REQUIRED',
        ticketIssuanceEnabled: false,
        pending: ['应用 JitWord 会话数据库迁移', ...status.pending],
      };
    }
    return status;
  }

  private async hasSessionStore(): Promise<boolean> {
    try {
      const tables = (await this.db.query("SHOW TABLES LIKE 'biz_jitword_session'")) as unknown[];
      return tables.length > 0;
    } catch {
      return false;
    }
  }

  async onModuleInit(): Promise<void> {
    if (!this.client.canRevokeSessions() || !(await this.hasSessionStore())) return;
    let pending: JitwordSessionEntity[];
    try {
      pending = await this.db.getRepository(JitwordSessionEntity).find({
        where: { status: 'REVOKE_PENDING' },
        order: { updatedAt: 'ASC' },
        take: 500,
      });
    } catch {
      return;
    }
    for (const session of pending) {
      if (!session.jti) {
        const revokedAt = new Date();
        await this.db.transaction(async (manager) => {
          const updated = await manager
            .getRepository(JitwordSessionEntity)
            .update(
              { id: session.id, status: 'REVOKE_PENDING', jti: IsNull() },
              { status: 'REVOKED', revokedAt, lastErrorCode: 'NO_JTI_ISSUED' },
            );
          if (!updated.affected) return;
          session.status = 'REVOKED';
          session.revokedAt = revokedAt;
          session.lastErrorCode = 'NO_JTI_ISSUED';
          await this.audit(
            manager,
            session,
            'jitword.session.revoked',
            '签票未完成，未创建远端会话',
            {
              reason: session.revokeReason,
              permission: session.permission,
            },
          );
        });
        continue;
      }
      await this.enqueuePendingRevoke(session.id);
    }

    const active = await this.db.getRepository(JitwordSessionEntity).find({
      where: { status: 'ACTIVE' },
      order: { expiresAt: 'ASC' },
    });
    for (const session of active) {
      try {
        await this.queue.addJitwordExpiryJob(session.id, session.expiresAt.getTime() - Date.now());
      } catch {
        // Keep the active session intact; the next startup will attempt to restore its expiry job.
      }
    }
  }

  async issueForBinding(input: CreateJitwordSessionInput) {
    if (!this.client.status().ticketIssuanceEnabled) {
      throw new ServiceUnavailableException('协同文档授权尚未完成安全配置，暂不能打开编辑器');
    }
    if (!(await this.hasSessionStore())) {
      throw new ServiceUnavailableException('协同文档会话数据库尚未迁移，请先完成数据库更新');
    }

    const repository = this.db.getRepository(JitwordSessionEntity);
    const pendingRevocation = await repository.findOne({
      where: [
        { bindingId: input.bindingId, status: 'REVOKE_PENDING' },
        { actorId: input.actorId, status: 'REVOKE_PENDING' },
      ],
    });
    if (pendingRevocation) throw new ConflictException('该文档的权限变更正在处理中，请稍后重试');

    const session = await repository.save(
      repository.create({
        bindingId: input.bindingId,
        businessType: input.businessType,
        businessId: input.businessId,
        actorId: input.actorId,
        docId: input.docId,
        jti: null,
        origin: input.origin,
        permission: 'READ',
        status: 'ISSUING',
        expiresAt: new Date(Date.now() + 900_000),
        revokeReason: null,
        revokeAttempts: 0,
        revokedAt: null,
        lastErrorCode: null,
      }),
    );

    let permission: 'READ' | 'EDIT';
    try {
      permission = await input.authorize();
    } catch (error) {
      await this.finishUnissuedSession(session.id, 'CRM_AUTHORIZATION_FAILED');
      throw error;
    }

    const permissionSaved = await repository.update(
      { id: session.id, status: 'ISSUING' },
      { permission },
    );
    if (!permissionSaved.affected) {
      await this.finishUnissuedSession(session.id, 'CRM_AUTHORIZATION_CHANGED');
      throw new ConflictException('业务授权状态已变化，请刷新后重试');
    }

    const issueStartedAt = Date.now();
    let issued: { ticket: string; jti: string; expiresIn: number; sessionExpiresAt: string };
    try {
      issued = await this.client.issueTicket({
        actorId: input.actorId,
        displayName: input.displayName,
        docId: input.docId,
        origin: input.origin,
        canEdit: permission === 'EDIT',
      });
    } catch (error) {
      await this.finishUnissuedSession(session.id, 'JITWORD_TICKET_ISSUE_FAILED');
      throw error;
    }

    try {
      const attached = await repository.update(
        { id: session.id, status: In(['ISSUING', 'REVOKE_PENDING']) },
        { jti: issued.jti, expiresAt: new Date(issued.sessionExpiresAt) },
      );
      if (!attached.affected)
        throw new ServiceUnavailableException('无法安全保存文档会话，已拒绝返回访问票据');

      const current = await repository.findOneByOrFail({ id: session.id });
      const latestPermission = await input.authorize().catch(() => null);
      if (current.status !== 'ISSUING' || latestPermission !== permission)
        throw new ConflictException('业务授权状态已变化，文档访问已阻止，请刷新后重试');

      const activated = await repository.update(
        { id: current.id, status: 'ISSUING', jti: issued.jti },
        { status: 'ACTIVE' },
      );
      if (!activated.affected)
        throw new ConflictException('业务授权状态已变化，文档访问已阻止，请刷新后重试');

      const active = await repository.findOneByOrFail({ id: current.id });
      await this.db.transaction(async (manager) => {
        await this.audit(manager, active, 'jitword.session.issued', '创建协同文档访问会话', {
          permission: active.permission,
          origin: active.origin,
          expiresAt: active.expiresAt.toISOString(),
        });
      });
      await this.queue.addJitwordExpiryJob(active.id, active.expiresAt.getTime() - Date.now());

      // Read the session AFTER asynchronous ACL checks: revocation may finish during them.
      const finalPermission = await input.authorize().catch(() => null);
      const unresolved = await repository.findOne({
        where: [
          { bindingId: input.bindingId, status: 'REVOKE_PENDING' },
          { actorId: input.actorId, status: 'REVOKE_PENDING' },
        ],
      });
      const finalSession = await repository.findOneByOrFail({ id: active.id });
      if (finalSession.status !== 'ACTIVE' || finalPermission !== permission || unresolved)
        throw new ConflictException('文档访问权限已变化，请刷新后重试');

      // Conservatively deduct all transport/audit/queue time from the ticket lifetime.
      const expiresIn = Math.floor((issueStartedAt + issued.expiresIn * 1000 - Date.now()) / 1000);
      if (expiresIn <= 0 || finalSession.expiresAt.getTime() <= Date.now())
        throw new ConflictException('文档访问凭证已过期，请重新打开文档');

      return {
        sessionId: active.id,
        ticket: issued.ticket,
        expiresIn,
        permission,
      };
    } catch (error) {
      // Covers EVERY failure after remote issuance, including the initial jti write.
      await this.compensateUndeliveredSession(session, issued);
      if (error instanceof ConflictException || error instanceof ServiceUnavailableException)
        throw error;
      throw new ServiceUnavailableException('文档会话保存或授权确认失败，请稍后重试');
    }
  }

  private async compensateUndeliveredSession(
    session: JitwordSessionEntity,
    issued: { jti: string; sessionExpiresAt: string },
  ): Promise<void> {
    const revoked = await this.revokeUnpersistedTicket(issued.jti);
    try {
      const repository = this.db.getRepository(JitwordSessionEntity);
      await repository.update(
        { id: session.id },
        {
          jti: issued.jti,
          expiresAt: new Date(issued.sessionExpiresAt),
          status: revoked ? 'REVOKED' : 'REVOKE_PENDING',
          revokedAt: revoked ? new Date() : null,
          revokeReason: 'TICKET_NOT_DELIVERED',
          lastErrorCode: 'JITWORD_TICKET_DELIVERY_FAILED',
        },
      );
      const latest = await repository.findOneByOrFail({ id: session.id });
      await this.db.transaction(async (manager) => {
        await this.audit(
          manager,
          latest,
          'jitword.session.issue_failed',
          '协同文档访问授权未交付',
          {
            errorCode: 'JITWORD_TICKET_DELIVERY_FAILED',
            remoteRevoked: revoked,
          },
          'FAILURE',
        );
      });
    } catch {
      // Never release the ticket even if storage is unavailable; remote hard expiry still applies.
    }
    if (!revoked) {
      try {
        await this.enqueuePendingRevoke(session.id);
      } catch {
        // Persisted pending sessions can be retried by close/revoke or startup recovery.
      }
    }
  }

  private async finishUnissuedSession(sessionId: string, errorCode: string): Promise<void> {
    const repository = this.db.getRepository(JitwordSessionEntity);
    try {
      const failed = await repository.update(
        { id: sessionId, status: 'ISSUING' },
        { status: 'FAILED', lastErrorCode: errorCode },
      );
      if (failed.affected) {
        const session = await repository.findOneByOrFail({ id: sessionId });
        await this.db.transaction(async (manager) => {
          await this.audit(
            manager,
            session,
            'jitword.session.issue_failed',
            '协同文档访问授权失败',
            {
              errorCode,
              permission: session.permission,
            },
            'FAILURE',
          );
        });
        return;
      }

      const current = await repository.findOneBy({ id: sessionId });
      if (!current || current.status !== 'REVOKE_PENDING' || current.jti) return;
      const revokedAt = new Date();
      await this.db.transaction(async (manager) => {
        const result = await manager
          .getRepository(JitwordSessionEntity)
          .update(
            { id: sessionId, status: 'REVOKE_PENDING' },
            { status: 'REVOKED', revokedAt, lastErrorCode: null },
          );
        if (!result.affected) return;
        current.status = 'REVOKED';
        current.revokedAt = revokedAt;
        await this.audit(
          manager,
          current,
          'jitword.session.revoked',
          '签票前权限变化，未创建远端会话',
          {
            reason: current.revokeReason || errorCode,
            permission: current.permission,
          },
        );
      });
    } catch {
      // No ticket was returned; the short-lived ticket flow remains fail-closed.
    }
  }

  async revokeOwnSession(bindingId: string, sessionId: string, actorId: string) {
    const session = await this.db.getRepository(JitwordSessionEntity).findOne({
      where: { id: sessionId, bindingId, actorId },
    });
    if (!session) throw new ConflictException('文档会话不存在或不属于当前用户');
    if (['ACTIVE', 'ISSUING', 'REVOKE_PENDING'].includes(session.status)) {
      await this.requestRevoke({ id: session.id, bindingId, actorId }, 'USER_CLOSED_EDITOR');
    }
    const latest = await this.db
      .getRepository(JitwordSessionEntity)
      .findOneByOrFail({ id: session.id });
    return { sessionId: latest.id, status: latest.status };
  }

  async revokeForBinding(bindingId: string, reason: string): Promise<void> {
    await this.requestRevoke({ bindingId }, reason);
  }

  // Persist with the credential transaction; a crash cannot lose the revocation request.
  async markUserRevocation(manager: EntityManager, actorId: string, reason: string): Promise<void> {
    await manager
      .getRepository(JitwordSessionEntity)
      .update(
        { actorId, status: In(['ISSUING', 'ACTIVE', 'REVOKE_PENDING']) },
        { status: 'REVOKE_PENDING', revokeReason: reason.slice(0, 80) },
      );
  }

  async revokeForUser(actorId: string, reason: string, waitForCompletion = false): Promise<void> {
    await this.requestRevoke({ actorId }, reason);
    if (!waitForCompletion) return;
    const repository = this.db.getRepository(JitwordSessionEntity);
    const pending = await repository.findBy({ actorId, status: 'REVOKE_PENDING' });
    for (const session of pending) await this.processRevoke(session.id);
    if (await repository.countBy({ actorId, status: 'REVOKE_PENDING' })) {
      throw new ServiceUnavailableException('文档访问撤销正在处理中，请稍后重试');
    }
  }

  async revokeForBusiness(
    businessType: CreateJitwordSessionInput['businessType'],
    businessId: string,
    reason: string,
    actorId?: string,
  ): Promise<void> {
    const targets: Partial<FindOptionsWhere<JitwordSessionEntity>>[] = [
      { businessType, businessId, ...(actorId ? { actorId } : {}) },
    ];
    if (['customer', 'contract', 'delivery', 'ticket'].includes(businessType)) {
      const runner = this.db.createQueryRunner();
      try {
        const required = [
          'service_ticket',
          'customer_success_plan',
          'delivery_project',
          'contract',
        ];
        const ready = (await Promise.all(required.map((t) => runner.hasTable(t)))).every(Boolean);
        if (ready) {
          const filters: string[] = [];
          if (businessType === 'customer')
            filters.push(
              "(s.business_type='delivery' AND s.business_id IN(SELECT d.id FROM delivery_project d JOIN contract c ON c.id=d.contract_id WHERE c.customer_id=?))",
              "(s.business_type='ticket' AND s.business_id IN(SELECT id FROM service_ticket WHERE customer_id=?))",
              "(s.business_type='success' AND s.business_id IN(SELECT id FROM customer_success_plan WHERE customer_id=?))",
            );
          if (businessType === 'contract')
            filters.push(
              "(s.business_type='delivery' AND s.business_id IN(SELECT id FROM delivery_project WHERE contract_id=?))",
              "(s.business_type='ticket' AND s.business_id IN(SELECT id FROM service_ticket WHERE contract_id=?))",
              "(s.business_type='success' AND s.business_id IN(SELECT id FROM customer_success_plan WHERE contract_id=? OR ticket_id IN(SELECT id FROM service_ticket WHERE contract_id=?)))",
            );
          if (businessType === 'delivery')
            filters.push(
              "(s.business_type='ticket' AND s.business_id IN(SELECT id FROM service_ticket WHERE delivery_id=?))",
              "(s.business_type='success' AND s.business_id IN(SELECT id FROM customer_success_plan WHERE ticket_id IN(SELECT id FROM service_ticket WHERE delivery_id=?)))",
            );
          if (businessType === 'ticket')
            filters.push(
              "(s.business_type='success' AND s.business_id IN(SELECT id FROM customer_success_plan WHERE ticket_id=?))",
            );
          if (filters.length) {
            const condition = filters.join(' OR '),
              args = Array.from(
                { length: (condition.match(/\?/g) || []).length },
                () => businessId,
              );
            if (actorId) args.push(actorId);
            const children: Array<{ id: string }> = await runner.query(
              "SELECT s.id FROM biz_jitword_session s WHERE s.status IN ('ISSUING','ACTIVE','REVOKE_PENDING') AND (" +
                condition +
                ')' +
                (actorId ? ' AND s.actor_id=?' : ''),
              args,
            );
            if (children.length)
              targets.push({ id: In(children.map((s) => s.id)), ...(actorId ? { actorId } : {}) });
          }
        }
      } finally {
        await runner.release();
      }
    }
    await this.requestRevoke(targets.length === 1 ? targets[0] : targets, reason);
  }

  async revokeForUserBusiness(
    actorId: string,
    businessType: CreateJitwordSessionInput['businessType'],
    businessId: string,
    reason: string,
  ): Promise<void> {
    await this.revokeForBusiness(businessType, businessId, reason, actorId);
  }

  async revokeForRole(roleId: string, reason: string): Promise<void> {
    const rows = (await this.db.query(
      'SELECT user_id AS userId FROM sys_user_role WHERE role_id = ?',
      [roleId],
    )) as Array<{ userId: string }>;
    const userIds = [...new Set(rows.map((row) => row.userId))];
    if (userIds.length) await this.requestRevoke({ actorId: In(userIds) }, reason);
  }

  async processExpiry(sessionId: string): Promise<void> {
    await this.requestRevoke({ id: sessionId }, 'SESSION_TTL_EXPIRED');
  }

  async processRevoke(sessionId: string): Promise<void> {
    const repository = this.db.getRepository(JitwordSessionEntity);
    const session = await repository.findOneBy({ id: sessionId });
    if (!session || ['REVOKED', 'EXPIRED', 'FAILED'].includes(session.status)) return;
    if (session.status !== 'REVOKE_PENDING') return;

    const jti = session.jti;
    if (!jti) {
      await this.finishUnissuedSession(session.id, 'NO_JTI_ISSUED');
      return;
    }

    try {
      await this.client.revokeSession(jti);
    } catch {
      await repository.update(
        { id: session.id, status: 'REVOKE_PENDING', jti },
        { lastErrorCode: 'JITWORD_REVOKE_FAILED' },
      );
      throw new Error('JitWord revoke failed; Bull will retry');
    }

    await this.db.transaction(async (manager) => {
      const revokedAt = new Date();
      const updated = await manager
        .getRepository(JitwordSessionEntity)
        .update(
          { id: session.id, status: 'REVOKE_PENDING', jti },
          { status: 'REVOKED', revokedAt, lastErrorCode: null },
        );
      if (!updated.affected) return;
      const latest = await manager.getRepository(JitwordSessionEntity).findOneByOrFail({
        id: session.id,
      });
      await this.audit(manager, latest, 'jitword.session.revoked', '协同文档访问会话已撤销', {
        reason: latest.revokeReason,
        permission: latest.permission,
      });
    });
  }

  private async requestRevoke(
    where:
      | Partial<FindOptionsWhere<JitwordSessionEntity>>
      | Partial<FindOptionsWhere<JitwordSessionEntity>>[],
    reason: string,
  ): Promise<void> {
    const repository = this.db.getRepository(JitwordSessionEntity);
    const criteria = Array.isArray(where) ? where : [where];
    const targets = criteria.map(
      (w) =>
        ({
          ...w,
          status: In(['ISSUING', 'ACTIVE', 'REVOKE_PENDING']),
        }) as FindOptionsWhere<JitwordSessionEntity>,
    );

    // Persist the entire affected set before any queue I/O can fail.
    const update = { status: 'REVOKE_PENDING' as const, revokeReason: reason.slice(0, 80) };
    if (Array.isArray(where))
      await repository.createQueryBuilder().update().set(update).where(targets).execute();
    else await repository.update(targets[0], update);
    const sessions = await repository.find({
      where: Array.isArray(where)
        ? criteria.map(
            (w) => ({ ...w, status: 'REVOKE_PENDING' }) as FindOptionsWhere<JitwordSessionEntity>,
          )
        : ({ ...where, status: 'REVOKE_PENDING' } as FindOptionsWhere<JitwordSessionEntity>),
      order: { createdAt: 'ASC' },
    });
    let failed = false;
    for (const session of sessions) {
      try {
        await this.enqueuePendingRevoke(session.id);
      } catch {
        failed = true;
        try {
          await this.db.transaction(async (manager) => {
            await this.audit(
              manager,
              session,
              'jitword.session.revoke_enqueue_failed',
              '文档会话撤销任务提交失败，已保留待重试状态',
              { reason },
              'FAILURE',
            );
          });
        } catch {
          /* Pending state is preserved even when audit storage fails. */
        }
      }
    }
    if (failed) throw new ServiceUnavailableException('文档访问撤销正在处理中，请稍后重试');
  }

  private async enqueuePendingRevoke(sessionId: string): Promise<void> {
    const repository = this.db.getRepository(JitwordSessionEntity);
    const session = await repository.findOne({
      where: { id: sessionId, status: 'REVOKE_PENDING' },
    });
    const jti = session?.jti;
    if (!session || !jti) return;
    const nextAttempt = session.revokeAttempts + 1;
    const updated = await repository.update(
      { id: session.id, status: 'REVOKE_PENDING', jti },
      { revokeAttempts: nextAttempt },
    );
    if (updated.affected) await this.queue.addJitwordRevokeJob(session.id, nextAttempt);
  }

  private async revokeUnpersistedTicket(jti: string): Promise<boolean> {
    try {
      await this.client.revokeSession(jti);
      return true;
    } catch {
      return false;
    }
  }

  private async audit(
    manager: EntityManager,
    session: JitwordSessionEntity,
    action: string,
    summary: string,
    metadata: Record<string, unknown>,
    result: 'SUCCESS' | 'FAILURE' = 'SUCCESS',
  ): Promise<void> {
    await manager.getRepository(OperationLogEntity).save(
      Object.assign(new OperationLogEntity(), {
        userId: session.actorId,
        action,
        resourceType: 'jitword_session',
        resourceId: session.id,
        result,
        summary,
        traceId: null,
        metadata: {
          bindingId: session.bindingId,
          businessType: session.businessType,
          businessId: session.businessId,
          docId: session.docId,
          ...metadata,
        },
      }),
    );
  }
}
