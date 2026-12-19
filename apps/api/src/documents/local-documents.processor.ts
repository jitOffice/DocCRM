import { InjectQueue, Process, Processor } from '@nestjs/bull';
import type { OnModuleInit } from '@nestjs/common';
import type { Job, Queue } from 'bull';
import { DOCUMENT_QUEUE, LocalDocumentsService } from './local-documents.service';

@Processor(DOCUMENT_QUEUE)
export class LocalDocumentsProcessor implements OnModuleInit {
  constructor(
    private readonly service: LocalDocumentsService,
    @InjectQueue(DOCUMENT_QUEUE) private readonly queue: Queue,
  ) {}
  async onModuleInit() {
    await this.queue.add(
      'recover',
      {},
      {
        jobId: 'document-recover',
        repeat: { every: 60_000 },
        removeOnComplete: true,
        removeOnFail: 20,
      },
    );
    await this.service.recover();
  }
  @Process({ name: 'parse', concurrency: 2 })
  async parse(job: Job<{ id: string; generation: number }>) {
    await this.service.process(job.data.id, job.data.generation);
  }
  @Process('cleanup')
  async cleanup(job: Job<{ id: string }>) {
    await this.service.cleanup(job.data.id);
  }
  @Process('recover')
  async recover() {
    await this.service.recover();
  }
}
