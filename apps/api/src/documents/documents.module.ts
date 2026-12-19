import { SNAPSHOT_ENTITIES } from './document-snapshot.entity';
import { DocumentSnapshotsController } from './document-snapshots.controller';
import { DocumentSnapshotsService, SNAPSHOT_QUEUE } from './document-snapshots.service';
import { DocumentSnapshotsProcessor } from './document-snapshots.processor';
import { LocalDocumentPreviewController } from './local-document-preview.controller';
import { LocalDocumentPreviewService } from './local-document-preview.service';
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CrmModule } from '../crm/crm.module';
import { FinanceModule } from '../finance/finance.module';
import { OperationsModule } from '../operations/operations.module';
import { RbacModule } from '../rbac/rbac.module';
import { JitwordModule } from '../jitword/jitword.module';
import { BusinessDocumentBindingEntity } from './business-document-binding.entity';
import { BusinessDocumentBindingSourceEntity } from './business-document-binding-source.entity';
import { DocumentBindingsController } from './document-bindings.controller';
import { DocumentBindingsService } from './document-bindings.service';
import { DocumentChunkEntity, LocalDocumentEntity } from './local-document.entity';
import { LocalDocumentsController } from './local-documents.controller';
import { DOCUMENT_QUEUE, LocalDocumentsService } from './local-documents.service';
import { LocalDocumentsProcessor } from './local-documents.processor';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ...SNAPSHOT_ENTITIES,
      BusinessDocumentBindingEntity,
      BusinessDocumentBindingSourceEntity,
      LocalDocumentEntity,
      DocumentChunkEntity,
    ]),
    BullModule.registerQueue({ name: DOCUMENT_QUEUE }, { name: SNAPSHOT_QUEUE }),
    CrmModule,
    FinanceModule,
    OperationsModule,
    RbacModule,
    JitwordModule,
  ],
  controllers: [
    LocalDocumentPreviewController,
    DocumentSnapshotsController,
    DocumentBindingsController,
    LocalDocumentsController,
  ],
  providers: [
    LocalDocumentPreviewService,
    DocumentSnapshotsService,
    DocumentSnapshotsProcessor,
    DocumentBindingsService,
    LocalDocumentsService,
    LocalDocumentsProcessor,
  ],
  exports: [DocumentBindingsService, LocalDocumentsService],
})
export class DocumentsModule {}
