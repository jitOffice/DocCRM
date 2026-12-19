import { OperationsModule } from '../operations/operations.module';
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { DocumentsModule } from '../documents/documents.module';
import { CrmModule } from '../crm/crm.module';
import { UsersModule } from '../users/users.module';
import {
  AiConversationEntity,
  AiRunEntity,
  AiActionDraftEntity,
  AiTaskCreationEntity,
  AiTaskSuggestionEntity,
} from './ai-workspace.entity';
import { AiToolsService } from './ai-tools.service';
import { AiWorkspaceService, AI_QUEUE } from './ai-workspace.service';
import { AiWorkspaceController, AiWorkspaceProcessor } from './ai-workspace.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RbacModule } from '../rbac/rbac.module';
import { AiProviderEntity, AiCallLogEntity } from './ai-provider.entity';
import { AiKeyVaultService } from './ai-key-vault.service';
import { AiProviderService } from './ai-provider.service';
import { AiProviderController } from './ai-provider.controller';
import { BusinessInsightsService } from './business-insights.service';
import { BusinessInsightsController } from './business-insights.controller';
import { FinanceModule } from '../finance/finance.module';

@Module({
  imports: [
    OperationsModule,
    TypeOrmModule.forFeature([
      AiProviderEntity,
      AiCallLogEntity,
      AiConversationEntity,
      AiRunEntity,
      AiActionDraftEntity,
      AiTaskCreationEntity,
      AiTaskSuggestionEntity,
    ]),
    BullModule.registerQueue({ name: AI_QUEUE }),
    RbacModule,
    DocumentsModule,
    CrmModule,
    UsersModule,
    FinanceModule,
  ],
  providers: [
    AiKeyVaultService,
    AiProviderService,
    AiToolsService,
    AiWorkspaceService,
    AiWorkspaceProcessor,
    BusinessInsightsService,
  ],
  controllers: [AiProviderController, AiWorkspaceController, BusinessInsightsController],
  exports: [AiProviderService, AiWorkspaceService],
})
export class AiModule {}
