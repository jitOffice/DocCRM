import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { IsNull, type EntityManager } from 'typeorm';
import { UserEntity } from '../database/entities/user.entity';
import { RefreshTokenEntity } from '../database/entities/refresh-token.entity';
import { JitwordSessionService } from '../jitword/jitword-session.service';

// Both reset flows must hold the user write lock and use the same transaction.
@Injectable()
export class PasswordResetCredentialsService {
  constructor(private readonly sessions: JitwordSessionService) {}

  async change(manager: EntityManager, user: UserEntity, passwordHash: string): Promise<void> {
    await manager.getRepository(UserEntity).update(user.id, {
      passwordHash,
      authVersion: user.authVersion + 1,
    });
    await manager
      .getRepository(RefreshTokenEntity)
      .update({ userId: user.id, revokedAt: IsNull() }, { revokedAt: new Date() });
    await this.sessions.markUserRevocation(manager, user.id, 'USER_PASSWORD_RESET');
  }

  async finish(userId: string): Promise<void> {
    try {
      await this.sessions.revokeForUser(userId, 'USER_PASSWORD_RESET', true);
    } catch {
      throw new ServiceUnavailableException('密码已更新，文档会话撤销正在处理中，请稍后重试');
    }
  }
}
