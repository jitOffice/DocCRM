import { PasswordResetEntity } from './entities/password-reset.entity';
import { RegistrationInvitationEntity } from './entities/registration-invitation.entity';
import { ContractAmendmentEntity } from '../finance/amendment.entity';
import { NotificationEntity } from '../notifications/notification.entity';
import { APPROVAL_ENTITIES } from '../approvals/approval.entities';
import { FINANCE_ENTITIES } from '../finance/entities';
import { UtcTimestampsSubscriber } from './utc-timestamps.subscriber';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { GraphOutboxSubscriber } from '../graph/graph-outbox.subscriber';
import { DeliveryHandoverEntity } from '../operations/handover.entity';
import { DeliveryProjectEntity, DeliveryMilestoneEntity } from '../operations/delivery.entity';
import {
  ServiceTicketEntity,
  ServiceTicketRecordEntity,
  ServiceTicketAttachmentEntity,
} from '../operations/ticket.entity';
import { SuccessPlanEntity } from '../operations/success-plan.entity';
import {
  GraphOutboxEntity,
  GraphProjectionLockEntity,
  GraphRebuildEntity,
} from '../graph/graph-outbox.entity';
import { AiProviderEntity, AiCallLogEntity } from '../ai/ai-provider.entity';
import {
  AiConversationEntity,
  AiRunEntity,
  AiActionDraftEntity,
  AiTaskCreationEntity,
  AiTaskSuggestionEntity,
} from '../ai/ai-workspace.entity';
import { loadEnvironmentFiles } from '../config/load-env';
import { validateEnvironment } from '../config/env.validation';
import { DataShareEntity } from './entities/data-share.entity';
import { DepartmentMemberEntity } from './entities/department-member.entity';
import { DepartmentEntity } from './entities/department.entity';
import { OperationLogEntity } from './entities/operation-log.entity';
import { PermissionEntity } from './entities/permission.entity';
import { RefreshTokenEntity } from './entities/refresh-token.entity';
import { RoleDataScopeEntity } from './entities/role-data-scope.entity';
import { RolePermissionEntity } from './entities/role-permission.entity';
import { RoleEntity } from './entities/role.entity';
import { UserRoleEntity } from './entities/user-role.entity';
import { UserEntity } from './entities/user.entity';
import { RegistrationDeviceUseEntity } from './entities/registration-device-use.entity';

import { CRM_ENTITIES } from '../crm/entities';
import { BusinessDocumentBindingEntity } from '../documents/business-document-binding.entity';
import { BusinessDocumentBindingSourceEntity } from '../documents/business-document-binding-source.entity';
import { JitwordSessionEntity } from '../jitword/jitword-session.entity';
import { SNAPSHOT_ENTITIES } from '../documents/document-snapshot.entity';
import { LocalDocumentEntity, DocumentChunkEntity } from '../documents/local-document.entity';

loadEnvironmentFiles();

const env = validateEnvironment(process.env as Record<string, unknown>);

export const AppDataSource = new DataSource({
  type: 'mysql',
  host: env.DB_HOST,
  port: env.DB_PORT,
  username: env.DB_USERNAME,
  password: env.DB_PASSWORD,
  database: env.DB_DATABASE,
  entities: [
    ContractAmendmentEntity,
    SuccessPlanEntity,
    ServiceTicketEntity,
    ServiceTicketRecordEntity,
    ServiceTicketAttachmentEntity,
    DeliveryHandoverEntity,
    DeliveryProjectEntity,
    DeliveryMilestoneEntity,
    GraphOutboxEntity,
    GraphProjectionLockEntity,
    GraphRebuildEntity,
    AiProviderEntity,
    AiCallLogEntity,
    AiConversationEntity,
    AiRunEntity,
    AiActionDraftEntity,
    AiTaskCreationEntity,
    AiTaskSuggestionEntity,
    ...SNAPSHOT_ENTITIES,
    LocalDocumentEntity,
    DocumentChunkEntity,
    ...APPROVAL_ENTITIES,
    BusinessDocumentBindingEntity,
    BusinessDocumentBindingSourceEntity,
    JitwordSessionEntity,
    ...Object.values(CRM_ENTITIES),
    ...Object.values(FINANCE_ENTITIES),
    NotificationEntity,
    RegistrationInvitationEntity,
    UserEntity,
    RegistrationDeviceUseEntity,
    PasswordResetEntity,
    RefreshTokenEntity,
    OperationLogEntity,
    DepartmentEntity,
    DepartmentMemberEntity,
    RoleEntity,
    UserRoleEntity,
    PermissionEntity,
    RolePermissionEntity,
    RoleDataScopeEntity,
    DataShareEntity,
  ],
  migrations: [join(__dirname, 'migrations/*{.ts,.js}')],
  subscribers: [UtcTimestampsSubscriber, GraphOutboxSubscriber],
  synchronize: false,
  migrationsRun: false,
  logging: env.DB_LOGGING,
  timezone: 'Z',
  charset: 'utf8mb4',
  extra: {
    connectionLimit: env.DB_CONNECTION_LIMIT,
    charset: 'utf8mb4',
    waitForConnections: true,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0,
  },
});
