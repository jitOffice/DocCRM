import { Process, Processor } from '@nestjs/bull';
import type { Job } from 'bull';
import { DocumentSnapshotsService, SNAPSHOT_QUEUE } from './document-snapshots.service';
@Processor(SNAPSHOT_QUEUE)
export class DocumentSnapshotsProcessor {
  constructor(private readonly service: DocumentSnapshotsService) {}
  @Process({ name: 'persist', concurrency: 2 }) process(job: Job<{ id: string }>) {
    return this.service.process(job.data.id);
  }
}
