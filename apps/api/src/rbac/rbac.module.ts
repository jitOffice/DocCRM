import { RegistrationInvitationEntity } from '../database/entities/registration-invitation.entity';
import { RegistrationInvitationsController } from './registration-invitations.controller';
import { RegistrationInvitationsService } from './registration-invitations.service';
import { OrganizationAccessService } from './organization-access.service';
import { PasswordResetCredentialsService } from './password-reset-credentials.service';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataShareEntity } from '../database/entities/data-share.entity';
import { DepartmentMemberEntity } from '../database/entities/department-member.entity';
import { DepartmentEntity } from '../database/entities/department.entity';
import { OperationLogEntity } from '../database/entities/operation-log.entity';
import { PermissionEntity } from '../database/entities/permission.entity';
import { RefreshTokenEntity } from '../database/entities/refresh-token.entity';
import { RoleDataScopeEntity } from '../database/entities/role-data-scope.entity';
import { RolePermissionEntity } from '../database/entities/role-permission.entity';
import { RoleEntity } from '../database/entities/role.entity';
import { UserRoleEntity } from '../database/entities/user-role.entity';
import { UserEntity } from '../database/entities/user.entity';
import { LoggingModule } from '../logging/logging.module';
import { JitwordModule } from '../jitword/jitword.module';
import { UsersModule } from '../users/users.module';
import { AdminUsersController } from './admin-users.controller';
import { AdminUsersService } from './admin-users.service';
import { AuditController } from './audit.controller';
import { AuditQueryService } from './audit-query.service';
import { DataScopeService } from './data-scope.service';
import { DepartmentHierarchyService } from './department-hierarchy.service';
import { OrganizationResolverService } from './organization-resolver.service';
import { DepartmentsController } from './departments.controller';
import { DepartmentsService } from './departments.service';
import { PermissionCatalogController } from './permission-catalog.controller';
import { PermissionCatalogService } from './permission-catalog.service';
import { PermissionService } from './permission.service';
import { RbacSeedService } from './rbac-seed.service';
import { RolesController } from './roles.controller';
import { RolesService } from './roles.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      RegistrationInvitationEntity,
      UserEntity,
      UserRoleEntity,
      RefreshTokenEntity,
      DepartmentEntity,
      DepartmentMemberEntity,
      RoleEntity,
      PermissionEntity,
      RolePermissionEntity,
      RoleDataScopeEntity,
      DataShareEntity,
      OperationLogEntity,
    ]),
    UsersModule,
    LoggingModule,
    JitwordModule,
  ],
  controllers: [
    RegistrationInvitationsController,
    AdminUsersController,
    DepartmentsController,
    RolesController,
    PermissionCatalogController,
    AuditController,
  ],
  providers: [
    PasswordResetCredentialsService,
    RegistrationInvitationsService,
    OrganizationAccessService,
    DepartmentHierarchyService,
    OrganizationResolverService,
    DataScopeService,
    PermissionService,
    AdminUsersService,
    DepartmentsService,
    RolesService,
    PermissionCatalogService,
    AuditQueryService,
    RbacSeedService,
  ],
  exports: [PasswordResetCredentialsService, RegistrationInvitationsService, OrganizationAccessService, PermissionService, DataScopeService, DepartmentHierarchyService, OrganizationResolverService, RbacSeedService],
})
export class RbacModule {}
