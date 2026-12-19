import type { DataSource } from 'typeorm';
import { JitwordSessionService } from './jitword-session.service';
import { JitwordSessionEntity } from './jitword-session.entity';
import { JitwordClient } from './jitword.client';
import type { QueueService } from '../queue/queue.module';

function harness() {
  const rows: JitwordSessionEntity[] = [];
  const matches = (row: JitwordSessionEntity, where: unknown): boolean => {
    if (Array.isArray(where)) return where.some((w) => matches(row, w));
    return Object.entries(where as Record<string, unknown>).every(([k, v]) => {
      const actual = (row as unknown as Record<string, unknown>)[k];
      if (v && typeof v === 'object' && '_type' in v) {
        const op = v as { _type: string; _value: unknown[] };
        return op._type === 'in' ? op._value.includes(actual) : actual === null;
      }
      return actual === v;
    });
  };
  const repository = {
    create: (v: object) =>
      Object.assign(new JitwordSessionEntity(), { id: 'session-' + rows.length }, v),
    save: jest.fn(async (row: JitwordSessionEntity) => {
      rows.push(row);
      return row;
    }),
    find: jest.fn(async ({ where }) => rows.filter((row) => matches(row, where))),
    findOne: jest.fn(async ({ where }) => rows.find((row) => matches(row, where)) || null),
    findOneBy: jest.fn(async (where) => rows.find((row) => matches(row, where)) || null),
    findOneByOrFail: jest.fn(async (where) => {
      const row = rows.find((r) => matches(r, where));
      if (!row) throw Error('Missing test row');
      return row;
    }),
    update: jest.fn(async (where, values) => {
      const found = rows.filter((row) => matches(row, where));
      found.forEach((row) => Object.assign(row, values));
      return { affected: found.length };
    }),
  };
  const audit = { save: jest.fn(async (v) => v) };
  const db = {
    query: jest.fn(async () => [{}]),
    getRepository: (t: unknown) => (t === JitwordSessionEntity ? repository : audit),
    transaction: async (fn: (manager: unknown) => unknown) => fn(db),
  };
  const client = {
    status: () => ({ ticketIssuanceEnabled: true }),
    issueTicket: jest.fn(async () => ({
      ticket: 'secret-ticket',
      jti: 'jti-' + rows.length,
      expiresIn: 60,
      sessionExpiresAt: new Date(Date.now() + 900000).toISOString(),
    })),
    revokeSession: jest.fn(async () => undefined),
  };
  const queue = {
    addJitwordExpiryJob: jest.fn(async () => 'expiry'),
    addJitwordRevokeJob: jest.fn(async () => 'revoke'),
  };
  const service = new JitwordSessionService(
    db as unknown as DataSource,
    client as unknown as JitwordClient,
    queue as unknown as QueueService,
  );
  const input = {
    actorId: 'user-1',
    displayName: '当前用户',
    docId: 'doc-1',
    bindingId: 'binding-1',
    businessType: 'customer' as const,
    businessId: 'customer-1',
    origin: 'http://localhost:5173',
    authorize: jest.fn(async (): Promise<'EDIT' | 'READ'> => 'EDIT'),
  };
  return { service, input, rows, repository, audit, client, queue };
}

describe('JitWord session safeguards (unit doubles, no database or network)', () => {
  it('keeps actors separate, obtains fresh tickets, and never stores or audits ticket plaintext', async () => {
    const h = harness();
    await h.service.issueForBinding(h.input);
    await h.service.issueForBinding({ ...h.input, actorId: 'user-2' });
    expect(h.client.issueTicket.mock.calls[1]).toEqual([
      expect.objectContaining({ actorId: 'user-2', canEdit: true }),
    ]);
    expect(h.rows.map((r) => r.actorId)).toEqual(['user-1', 'user-2']);
    expect(JSON.stringify(h.rows)).not.toContain('secret-ticket');
    expect(JSON.stringify(h.audit.save.mock.calls)).not.toContain('secret-ticket');
  });
  it('blocks new tickets when another document still has an unresolved revocation for this actor', async () => {
    const h = harness();
    await h.service.issueForBinding(h.input);
    h.rows[0].status = 'REVOKE_PENDING';
    await expect(
      h.service.issueForBinding({ ...h.input, bindingId: 'other-binding' }),
    ).rejects.toThrow('权限变更');
    expect(h.client.issueTicket).toHaveBeenCalledTimes(1);
  });
  it('does not return a ticket when authorization changes during expiry scheduling', async () => {
    const h = harness();
    h.queue.addJitwordExpiryJob.mockImplementationOnce(async () => {
      h.input.authorize.mockResolvedValue('READ');
      return 'expiry';
    });
    await expect(h.service.issueForBinding(h.input)).rejects.toThrow('权限已变化');
    expect(h.rows[0].status).toBe('REVOKED');
    expect(h.client.revokeSession).toHaveBeenCalled();
  });
  it('writes a sanitized failure audit when ticket transport fails', async () => {
    const h = harness();
    h.client.issueTicket.mockRejectedValueOnce(new Error('upstream-secret'));
    await expect(h.service.issueForBinding(h.input)).rejects.toThrow();
    expect(h.rows[0].status).toBe('FAILED');
    expect(h.audit.save).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'jitword.session.issue_failed', result: 'FAILURE' }),
    );
    expect(JSON.stringify(h.audit.save.mock.calls)).not.toContain('upstream-secret');
  });
  it('keeps failed revocation pending, permits retry, and prevents cross-user session closure', async () => {
    const h = harness();
    await h.service.issueForBinding(h.input);
    await expect(h.service.revokeOwnSession('binding-1', h.rows[0].id, 'outsider')).rejects.toThrow(
      '不属于',
    );
    await h.service.revokeOwnSession('binding-1', h.rows[0].id, 'user-1');
    h.client.revokeSession.mockRejectedValueOnce(new Error('network unavailable'));
    await expect(h.service.processRevoke(h.rows[0].id)).rejects.toThrow('retry');
    expect(h.rows[0]).toEqual(
      expect.objectContaining({ status: 'REVOKE_PENDING', lastErrorCode: 'JITWORD_REVOKE_FAILED' }),
    );
    await h.service.processRevoke(h.rows[0].id);
    expect(h.rows[0].status).toBe('REVOKED');
  });
  it('marks every affected session pending even if the first queue submission fails', async () => {
    const h = harness();
    await h.service.issueForBinding(h.input);
    await h.service.issueForBinding({ ...h.input, actorId: 'user-2' });
    h.queue.addJitwordRevokeJob.mockRejectedValueOnce(new Error('queue offline'));
    await expect(h.service.revokeForBinding('binding-1', 'ACL_CHANGED')).rejects.toThrow(
      '正在处理中',
    );
    expect(h.rows.map((r) => r.status)).toEqual(['REVOKE_PENDING', 'REVOKE_PENDING']);
    expect(h.queue.addJitwordRevokeJob).toHaveBeenCalledTimes(2);
    expect(h.audit.save).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'jitword.session.revoke_enqueue_failed',
        result: 'FAILURE',
      }),
    );
  });
  it('does not deliver a session revoked during the last asynchronous authorization check', async () => {
    const h = harness();
    h.repository.findOneByOrFail.mockImplementation(async (where) => {
      const row = h.rows.find((r) => r.id === where.id);
      if (!row) throw Error('Missing test row');
      return Object.assign(new JitwordSessionEntity(), row); // Real ORM reads return snapshots.
    });
    h.input.authorize
      .mockResolvedValueOnce('EDIT')
      .mockResolvedValueOnce('EDIT')
      .mockImplementationOnce(async () => {
        await h.service.revokeForUser('user-1', 'USER_DISABLED');
        await h.service.processRevoke(h.rows[0].id);
        return 'EDIT';
      });
    await expect(h.service.issueForBinding(h.input)).rejects.toThrow('权限已变化');
  });
  it('compensates the remote ticket if persisting its identifier fails', async () => {
    const h = harness();
    h.repository.update
      .mockImplementationOnce(async (where, values) => {
        Object.assign(h.rows[0], values);
        return { affected: 1 };
      })
      .mockRejectedValueOnce(new Error('database-secret'));
    await expect(h.service.issueForBinding(h.input)).rejects.toThrow('保存或授权确认失败');
    expect(h.client.revokeSession).toHaveBeenCalledWith('jti-1');
    expect(h.rows[0].status).toBe('REVOKED');
    expect(JSON.stringify(h.audit.save.mock.calls)).not.toContain('database-secret');
  });
  it('persists a retryable identifier when direct compensation fails', async () => {
    const h = harness();
    h.queue.addJitwordExpiryJob.mockRejectedValueOnce(new Error('offline'));
    h.client.revokeSession.mockRejectedValueOnce(new Error('remote offline'));
    await expect(h.service.issueForBinding(h.input)).rejects.toThrow('保存或授权确认失败');
    expect(h.rows[0]).toEqual(expect.objectContaining({ status: 'REVOKE_PENDING', jti: 'jti-1' }));
    expect(h.queue.addJitwordRevokeJob).toHaveBeenCalled();
  });
  it.each(['ticket', 'session'])(
    'does not deliver an expired %s after slow local work',
    async (kind) => {
      const h = harness();
      const now = Date.now();
      const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
      try {
        h.queue.addJitwordExpiryJob.mockImplementationOnce(async () => {
          clock.mockReturnValue(now + (kind === 'ticket' ? 61_000 : 901_000));
          return 'expiry';
        });
        await expect(h.service.issueForBinding(h.input)).rejects.toThrow('已过期');
        expect(h.client.revokeSession).toHaveBeenCalled();
      } finally {
        clock.mockRestore();
      }
    },
  );
});
