import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FinanceModule } from '../finance/finance.module';
import { CrmModule } from '../crm/crm.module';
import { RbacModule } from '../rbac/rbac.module';
import { APPROVAL_ENTITIES } from './approval.entities';
import { ApprovalsController } from './approvals.controller';
import { ApprovalsService } from './approvals.service';
@Module({
  imports: [TypeOrmModule.forFeature(APPROVAL_ENTITIES), FinanceModule, CrmModule, RbacModule],
  providers: [ApprovalsService],
  controllers: [ApprovalsController],
  exports: [ApprovalsService],
})
export class ApprovalsModule {}
