import { AuditService } from './audit.service';
import { OperationLogEntity } from '../database/entities/operation-log.entity';

describe('AuditService transaction persistence', () => {
  const event = {
    action: 'system.user.registration.approved',
    userId: 'reviewer',
    resourceId: 'applicant',
    metadata: { departmentId: 'department', roleCodes: ['SALES'] },
  };
  function setup() {
    const fallback = { insert: jest.fn().mockResolvedValue({}) };
    const transactional = { insert: jest.fn().mockResolvedValue({}) };
    const manager = { getRepository: jest.fn().mockReturnValue(transactional) };
    const logger = { warn: jest.fn() };
    const service = new AuditService(
      fallback as never,
      logger as never,
      { getTraceId: () => 'trace' } as never,
    );
    return { service, fallback, transactional, manager, logger };
  }
  it('uses the approval transaction repository and preserves audit context', async () => {
    const { service, manager, transactional, fallback } = setup();
    await service.record(event, manager as never);
    expect(manager.getRepository).toHaveBeenCalledWith(OperationLogEntity);
    expect(transactional.insert).toHaveBeenCalledWith(
      expect.objectContaining({ ...event, result: 'SUCCESS', traceId: 'trace' }),
    );
    expect(fallback.insert).not.toHaveBeenCalled();
  });
  it('propagates transactional insertion errors so the approval can roll back', async () => {
    const { service, manager, transactional } = setup();
    const error = new Error('database insert failure');
    transactional.insert.mockRejectedValue(error);
    await expect(service.record(event, manager as never)).rejects.toBe(error);
  });
  it('preserves existing best-effort behavior for non-transactional audit callers', async () => {
    const { service, fallback, logger } = setup();
    fallback.insert.mockRejectedValue(new Error('database insert failure'));
    await expect(service.record(event)).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalled();
  });
});
