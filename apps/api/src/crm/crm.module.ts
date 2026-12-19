import { LoggingModule } from '../logging/logging.module';
import { JitwordModule } from '../jitword/jitword.module';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RbacModule } from '../rbac/rbac.module';
import { CrmService, CRM_ENTITIES } from './crm.service';
import { LifecycleController } from './lifecycle.controller';
import {
  CustomerController,
  ContactController,
  LeadController,
  OpportunityController,
  TaskController,
  ActivityController,
  CrmDirectoryController,
} from './crm.controller';
@Module({
  imports: [
    LoggingModule,
    RbacModule,
    JitwordModule,
    TypeOrmModule.forFeature(Object.values(CRM_ENTITIES)),
  ],
  controllers: [
    LifecycleController,
    CustomerController,
    ContactController,
    LeadController,
    OpportunityController,
    TaskController,
    ActivityController,
    CrmDirectoryController,
  ],
  providers: [CrmService],
  exports: [CrmService],
})
export class CrmModule {}
