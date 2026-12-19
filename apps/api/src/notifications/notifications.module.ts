import { Module, Injectable, OnModuleInit } from '@nestjs/common';
import { ApprovalsModule } from '../approvals/approvals.module';
import { BullModule, InjectQueue, Processor, Process } from '@nestjs/bull';
import type { Queue } from 'bull';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CrmModule } from '../crm/crm.module';
import { FinanceModule } from '../finance/finance.module';
import { OperationsModule } from '../operations/operations.module';
import { RbacModule } from '../rbac/rbac.module';
import { NotificationEntity } from './notification.entity';
import { NotificationsService } from './notifications.service';
import { NotificationsController } from './notifications.controller';
@Injectable()
export class NotificationSchedule implements OnModuleInit {
  constructor(@InjectQueue('notifications') private readonly queue: Queue) {}
  async onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    await this.queue.add(
      'scan',
      {},
      {
        jobId: 'notification-deadlines-v1',
        repeat: { every: 60000 },
        removeOnComplete: 20,
        removeOnFail: 100,
      },
    );
  }
}
@Processor('notifications')
export class NotificationProcessor {
  constructor(private readonly service: NotificationsService) {}
  @Process('scan') scan() {
    return this.service.scan();
  }
}
@Module({
  imports: [
    ApprovalsModule,
    CrmModule,
    FinanceModule,
    OperationsModule,
    RbacModule,
    TypeOrmModule.forFeature([NotificationEntity]),
    BullModule.registerQueue({ name: 'notifications' }),
  ],
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationSchedule, NotificationProcessor],
  exports: [NotificationsService],
})
export class NotificationsModule {}
