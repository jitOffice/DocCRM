import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AdminUsersService } from './admin-users.service';
import type { ActorContext } from './actor-context';
import { RegistrationInvitationEntity } from '../database/entities/registration-invitation.entity';

describe('AdminUsersService registration review authorization', () => {
  const actor: ActorContext = {
    actorId: 'actor-user-id',
    ip: null,
    userAgent: null,
  };

  function createService(systemAdminAssignments: number, pendingUser?: Record<string, unknown>) {
    const queryBuilder = {
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValue(systemAdminAssignments),
    };
    const userRepository = {
      findOne: jest.fn().mockResolvedValue(pendingUser),
    };
    const userRoleRepository = {
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
    };

    const service = new AdminUsersService(
      userRepository as never,
      userRoleRepository as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        transaction: async (fn: any) =>
          fn({
            getRepository: (entity: unknown) =>
              entity === RegistrationInvitationEntity
                ? {
                    findOne: jest.fn().mockResolvedValue(null),
                    createQueryBuilder: jest.fn().mockReturnValue({
                      where: jest.fn().mockReturnThis(),
                      andWhere: jest.fn().mockReturnThis(),
                      orderBy: jest.fn().mockReturnThis(),
                      getOne: jest.fn().mockResolvedValue(null),
                    }),
                  }
                : userRepository,
          }),
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    return { service, queryBuilder, userRepository };
  }

  it.each(['approve', 'reject'])('denies %s when the actor is not SYS_ADMIN', async (action) => {
    const { service, queryBuilder, userRepository } = createService(0);

    const request =
      action === 'approve'
        ? service.approveRegistration(
            'pending-user-id',
            { primaryDepartmentId: '', roleIds: [] },
            actor,
          )
        : service.rejectRegistration('pending-user-id', {}, actor);

    await expect(request).rejects.toBeInstanceOf(ForbiddenException);
    expect(queryBuilder.andWhere).toHaveBeenCalledWith('role.code = :roleCode', {
      roleCode: 'SYS_ADMIN',
    });
    expect(queryBuilder.andWhere).toHaveBeenCalledWith('role.status = :roleStatus', {
      roleStatus: 'ACTIVE',
    });
    expect(userRepository.findOne).not.toHaveBeenCalled();
  });

  it('keeps the department requirement after a SYS_ADMIN passes the authorization check', async () => {
    const { service } = createService(1, {
      id: 'pending-user-id',
      status: 'PENDING',
      primaryDepartmentId: null,
    });

    await expect(
      service.approveRegistration(
        'pending-user-id',
        { primaryDepartmentId: '', roleIds: [] },
        actor,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
