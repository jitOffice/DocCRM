import { OnModuleInit } from '@nestjs/common';
import { InjectQueue, Process, Processor } from '@nestjs/bull';
import type { Queue } from 'bull';
import { TicketAttachmentsService } from './ticket-attachments.service';

@Processor('ticket-attachments')
export class TicketAttachmentProcessor implements OnModuleInit {
  constructor(
    @InjectQueue('ticket-attachments') private readonly queue: Queue,
    private readonly files: TicketAttachmentsService,
  ) {}
  async onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    await this.queue.add(
      'cleanup',
      {},
      {
        jobId: 'ticket-attachment-cleanup-v1',
        repeat: { every: 60_000 },
        attempts: 5,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: 20,
        removeOnFail: 100,
      },
    );
  }
  @Process({ name: 'cleanup', concurrency: 1 }) cleanup() {
    return this.files.cleanup();
  }
}
