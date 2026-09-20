import { Injectable } from '@nestjs/common';
import { ConversationAutoIngestContract } from '@/server/lilka/conversations/domain/contracts/conversation-auto-ingest.contract';
import type { UUID } from '@/server/shared/types/uuid';
import { IngestProjectHistoryUseCase } from '../../domain/use-cases/ingest-project-history.use-case';

/**
 * Binds the conversation post-chat hook to the project-history ingestion use case. The use case
 * itself checks the per-project `autoIngestConversations` opt-in, so this adapter simply forwards.
 */
@Injectable()
export class ConversationAutoIngestAdapter extends ConversationAutoIngestContract {
  constructor(private readonly ingest: IngestProjectHistoryUseCase) {
    super();
  }

  async autoIngestConversationIfEnabled(projectId: string, conversationId: string): Promise<void> {
    await this.ingest.autoIngestConversationIfEnabled(projectId as UUID, conversationId);
  }
}
