import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { assertPending, nodeCompleted, requireSupportedBusiness } from './approval-policy';
describe('approval state rules', () => {
  it.each(['DRAFT', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'CANCELLED'] as const)(
    'rejects processing %s',
    (status) => expect(() => assertPending(status)).toThrow(ConflictException),
  );
  it('allows pending instances', () => expect(() => assertPending('PENDING')).not.toThrow());
  it('ANY requires one approval and ALL requires all approvals', () => {
    expect(nodeCompleted('ANY', ['PENDING', 'APPROVED'])).toBe(true);
    expect(nodeCompleted('ANY', ['PENDING', 'REJECTED'])).toBe(false);
    expect(nodeCompleted('ALL', ['PENDING', 'APPROVED'])).toBe(false);
    expect(nodeCompleted('ALL', ['APPROVED', 'APPROVED'])).toBe(true);
    expect(nodeCompleted('ALL', [])).toBe(false);
  });
  it('fails closed for unbound proposal and ledger approvals', () => {
    for (const type of ['proposal', 'payment', 'receipt'])
      expect(() => requireSupportedBusiness(type)).toThrow(ServiceUnavailableException);
  });
});
