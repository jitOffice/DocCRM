import { JitwordModule } from '../jitword/jitword.module';
import { AssigneeQueryService } from './assignee-query.service';
import { BullModule } from '@nestjs/bull';
import { TicketAttachmentProcessor } from './ticket-attachments.processor';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RbacModule } from '../rbac/rbac.module';
import { FinanceModule } from '../finance/finance.module';
import { DeliveryHandoverEntity } from './handover.entity';
import { DeliveryProjectEntity, DeliveryMilestoneEntity } from './delivery.entity';
import { DeliveryService } from './delivery.service';
import { DeliveryController } from './delivery.controller';
import { CrmModule } from '../crm/crm.module';
import {
  ServiceTicketEntity,
  ServiceTicketRecordEntity,
  ServiceTicketAttachmentEntity,
} from './ticket.entity';
import { TicketService } from './ticket.service';
import { TicketAttachmentsService } from './ticket-attachments.service';
import { TicketController } from './ticket.controller';
import { SuccessPlanService } from './success-plan.service';
import { SuccessPlanController } from './success-plan.controller';
import { SuccessPlanEntity } from './success-plan.entity';
@Module({
  imports: [
    JitwordModule,
    BullModule.registerQueue({ name: 'ticket-attachments' }),
    TypeOrmModule.forFeature([
      DeliveryHandoverEntity,
      DeliveryProjectEntity,
      DeliveryMilestoneEntity,
      ServiceTicketEntity,
      ServiceTicketRecordEntity,
      ServiceTicketAttachmentEntity,
    ]),
    CrmModule,
    TypeOrmModule.forFeature([SuccessPlanEntity]),
    RbacModule,
    FinanceModule,
  ],
  providers: [
    AssigneeQueryService,
    TicketAttachmentProcessor,
    DeliveryService,
    TicketService,
    TicketAttachmentsService,
    SuccessPlanService,
  ],
  controllers: [DeliveryController, TicketController, SuccessPlanController],
  exports: [DeliveryService, TicketService, SuccessPlanService],
})
export class OperationsModule {}
