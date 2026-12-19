import { ConflictException } from '@nestjs/common';
import { AdminUsersService } from './admin-users.service';
import { DepartmentEntity } from '../database/entities/department.entity';
import { RoleEntity } from '../database/entities/role.entity';
import { UserEntity } from '../database/entities/user.entity';
import { UserRoleEntity } from '../database/entities/user-role.entity';
import { assertInvitationValid } from './registration-invitations.service';
describe('team member safety', () => {
  it('refuses deleting the final active system administrator inside the transaction', async () => {
    const query = {
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValue(1),
    };
    const update = jest.fn();
    const manager = {
      getRepository: (entity: unknown) => {
        if (entity === RoleEntity) return { findOne: async () => ({ id: 'sys' }) };
        if (entity === UserEntity)
          return { findOne: async () => ({ id: 'last', status: 'ACTIVE' }), update };
        if (entity === UserRoleEntity)
          return { findOneBy: async () => ({ roleId: 'sys' }), createQueryBuilder: () => query };
        if (entity === DepartmentEntity) return { countBy: async () => 0 };
        throw new Error('Unexpected mutation');
      },
    };
    const service = new AdminUsersService(
      {} as never,
      { createQueryBuilder: () => query } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { transaction: async (callback: any) => callback(manager) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(
      service.remove('last', { actorId: 'actor', ip: null, userAgent: null }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(update).not.toHaveBeenCalled();
  });
  it.each([null, { usedAt: new Date() }, { revokedAt: new Date() }, { expiresAt: new Date(0) }])(
    'rejects unavailable invitations',
    (invite) => {
      expect(() => assertInvitationValid(invite as never)).toThrow();
    },
  );
});
