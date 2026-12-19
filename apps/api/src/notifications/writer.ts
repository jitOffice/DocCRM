import { randomUUID } from 'node:crypto';
import { type EntityManager, QueryFailedError } from 'typeorm';
import { NotificationEntity } from './notification.entity';
import { UserRoleEntity } from '../database/entities/user-role.entity';
export async function notify(
  m: EntityManager,
  input: {
    recipientId: string;
    eventKey: string;
    kind: string;
    title: string;
    resourceCode?: string;
    resourceId?: string;
  },
) {
  try {
    await m.getRepository(NotificationEntity).insert({
      ...input,
      id: randomUUID(),
      resourceCode: input.resourceCode ?? null,
      resourceId: input.resourceId ?? null,
      readAt: null,
      createdAt: new Date(),
    });
    return true;
  } catch (error) {
    if (
      error instanceof QueryFailedError &&
      (error.driverError as { code?: string }).code === 'ER_DUP_ENTRY'
    )
      return false;
    throw error;
  }
}
export async function notifyRoleMembers(m: EntityManager, roleId: string) {
  const eventKey = 'role:' + randomUUID();
  for (const member of await m.getRepository(UserRoleEntity).findBy({ roleId }))
    await notify(m, {
      recipientId: member.userId,
      eventKey,
      kind: 'PERMISSION_CHANGED',
      title: '角色权限已调整，请刷新页面确认可用功能',
    });
}
