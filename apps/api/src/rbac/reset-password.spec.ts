import {
  BadRequestException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { validate } from 'class-validator';
import { PasswordResetCredentialsService } from './password-reset-credentials.service';
import { AdminUsersService } from './admin-users.service';
import { ResetUserPasswordDto } from './dto/admin-users.dto';
import { UserEntity } from '../database/entities/user.entity';
import { RefreshTokenEntity } from '../database/entities/refresh-token.entity';
import { PERMISSION_SEEDS, ROLE_PERMISSION_SEEDS, SYSTEM_ADMIN_ROLE } from './rbac.constants';

const password = 'New-Strong-Password-123!';
const actor = { actorId: 'admin', ip: '127.0.0.1', userAgent: 'password-reset-test' };
function setup(admin = true) {
  const target = {
    id: 'target',
    username: 'sales',
    email: 'sales@example.com',
    authVersion: 8,
    status: 'ACTIVE',
    primaryDepartmentId: 'department',
  };
  const users = { findOne: jest.fn().mockResolvedValue(target), update: jest.fn() };
  const refresh = { update: jest.fn() };
  const qb = {
    innerJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getCount: jest.fn().mockResolvedValue(admin ? 1 : 0),
  };
  const manager = {
    getRepository: (entity: unknown) =>
      entity === UserEntity ? users : entity === RefreshTokenEntity ? refresh : undefined,
  };
  const db = { transaction: jest.fn(async (fn) => fn(manager)) };
  const hash = jest.fn().mockResolvedValue('argon-hash');
  const audit = { record: jest.fn() };
  const sessions = { markUserRevocation: jest.fn(), revokeForUser: jest.fn() };
  const service = new AdminUsersService(
    users as never,
    { createQueryBuilder: () => qb } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    db as never,
    { hash } as never,
    {} as never,
    audit as never,
    sessions as never,
    new PasswordResetCredentialsService(sessions as never),
    {} as never,
  );
  return { service, target, users, refresh, qb, manager, db, hash, audit, sessions };
}
describe('administrator password reset', () => {
  it.each(['ADMIN', 'DEPARTMENT_MANAGER', 'SALES', 'disabled SYS_ADMIN'])(
    'denies %s even if the route permission was granted',
    async () => {
      const f = setup(false);
      await expect(
        f.service.resetPassword('target', { newPassword: password }, actor),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(f.hash).not.toHaveBeenCalled();
      expect(f.db.transaction).not.toHaveBeenCalled();
      expect(f.qb.andWhere).toHaveBeenCalledWith('role.code = :roleCode', {
        roleCode: SYSTEM_ADMIN_ROLE,
      });
      expect(f.qb.andWhere).toHaveBeenCalledWith('role.status = :roleStatus', {
        roleStatus: 'ACTIVE',
      });
    },
  );
  it('returns 404 for absent or deleted target', async () => {
    const f = setup();
    f.users.findOne.mockResolvedValue(null as never);
    await expect(
      f.service.resetPassword('target', { newPassword: password }, actor),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(f.hash).not.toHaveBeenCalled();
  });
  it('updates only credentials and revokes sessions in the same audited transaction', async () => {
    const f = setup();
    await expect(
      f.service.resetPassword('target', { newPassword: password }, actor),
    ).resolves.toEqual({ success: true });
    expect(f.hash).toHaveBeenCalledWith(password);
    expect(f.users.update).toHaveBeenCalledWith('target', {
      passwordHash: 'argon-hash',
      authVersion: 9,
    });
    expect(f.refresh.update).toHaveBeenCalledWith(expect.objectContaining({ userId: 'target' }), {
      revokedAt: expect.any(Date),
    });
    expect(f.sessions.markUserRevocation).toHaveBeenCalledWith(
      f.manager,
      'target',
      'USER_PASSWORD_RESET',
    );
    expect(f.sessions.revokeForUser).toHaveBeenCalledWith('target', 'USER_PASSWORD_RESET', true);
    expect(f.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'system.user.password.reset',
        userId: actor.actorId,
        resourceId: 'target',
        result: 'SUCCESS',
        ip: actor.ip,
        userAgent: actor.userAgent,
      }),
      f.manager,
    );
    const serialized = JSON.stringify(f.audit.record.mock.calls);
    expect(serialized).not.toContain(password);
    expect(serialized).not.toContain('argon-hash');
    expect(serialized).not.toContain('passwordHash');
    expect(f.target).toMatchObject({
      status: 'ACTIVE',
      primaryDepartmentId: 'department',
      authVersion: 8,
    });
  });
  it('sanitizes persistence errors that might include the hash', async () => {
    const f = setup();
    f.users.update.mockRejectedValue(new Error('SQL argon-hash ' + password) as never);
    await expect(
      f.service.resetPassword('target', { newPassword: password }, actor),
    ).rejects.toEqual(new InternalServerErrorException('密码重置未完成，请稍后重试'));
    expect(f.sessions.revokeForUser).not.toHaveBeenCalled();
  });
  it('does not report success if remote revocation has not completed', async () => {
    const f = setup();
    f.sessions.revokeForUser.mockRejectedValue(new Error('remote unavailable') as never);
    await expect(
      f.service.resetPassword('target', { newPassword: password }, actor),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(f.audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({
        result: 'FAILURE',
        metadata: { passwordChanged: true, sessionRevocation: 'PENDING' },
      }),
    );
  });
  it.each(['', 'short', 'x'.repeat(129), null, 123])(
    'rejects invalid direct service input %p',
    async (input) => {
      const f = setup();
      await expect(
        f.service.resetPassword('target', { newPassword: input as string }, actor),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(f.hash).not.toHaveBeenCalled();
    },
  );
  it('seeds the independent permission exclusively to SYS_ADMIN', () => {
    const code = 'system:user:reset-password';
    expect(PERMISSION_SEEDS.filter((p) => p.code === code)).toHaveLength(1);
    expect(
      Object.entries(ROLE_PERMISSION_SEEDS)
        .filter(([, codes]) => codes.includes(code))
        .map(([role]) => role),
    ).toEqual([SYSTEM_ADMIN_ROLE]);
  });
});
describe('ResetUserPasswordDto', () => {
  it.each([undefined, null, 12, '', 'x'.repeat(11), 'x'.repeat(129)])(
    'rejects %p with Chinese errors',
    async (newPassword) => {
      const dto = Object.assign(new ResetUserPasswordDto(), { newPassword });
      const errors = await validate(dto, { validationError: { target: false, value: false } });
      expect(errors.length).toBeGreaterThan(0);
      expect(JSON.stringify(errors)).toMatch(/新密码/);
      expect(errors[0]).not.toHaveProperty('value');
    },
  );
  it.each(['x'.repeat(12), 'x'.repeat(128), '密'.repeat(12), '🔐'.repeat(12)])(
    'accepts valid boundary password',
    async (newPassword) => {
      expect(await validate(Object.assign(new ResetUserPasswordDto(), { newPassword }))).toEqual(
        [],
      );
    },
  );
});
