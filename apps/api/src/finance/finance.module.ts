import { ContractAmendmentsService } from './amendment.service';
import { ContractAmendmentsController } from './amendment.controller';
import { ContractAmendmentEntity } from './amendment.entity';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RbacModule } from '../rbac/rbac.module';
import { CrmModule } from '../crm/crm.module';
import { UsersModule } from '../users/users.module';
import { LoggingModule } from '../logging/logging.module';
import { JitwordModule } from '../jitword/jitword.module';
import { FINANCE_ENTITIES } from './entities';
import { FinanceService } from './finance.service';
import { QuoteController, ContractController, PaymentsController } from './finance.controller';
@Module({
  imports: [
    RbacModule,
    CrmModule,
    UsersModule,
    LoggingModule,
    JitwordModule,
    TypeOrmModule.forFeature([...Object.values(FINANCE_ENTITIES), ContractAmendmentEntity]),
  ],
  controllers: [
    ContractAmendmentsController,
    QuoteController,
    ContractController,
    PaymentsController,
  ],
  providers: [FinanceService, ContractAmendmentsService],
  exports: [FinanceService, ContractAmendmentsService],
})
export class FinanceModule {}
