import { ReportsController } from '../crm/crm.controller';
import { DashboardService } from './dashboard.service';
import { RbacModule } from '../rbac/rbac.module';
import { Module } from '@nestjs/common';
import { CrmModule } from '../crm/crm.module';
import { FinanceModule } from '../finance/finance.module';
import { OperationsModule } from '../operations/operations.module';
import { CloseoutService } from './closeout.service';
import { CloseoutController } from './closeout.controller';
@Module({
  imports: [RbacModule, CrmModule, FinanceModule, OperationsModule],
  providers: [CloseoutService, DashboardService],
  controllers: [CloseoutController, ReportsController],
})
export class CloseoutModule {}
