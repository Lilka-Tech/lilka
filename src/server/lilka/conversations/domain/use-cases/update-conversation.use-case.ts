import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial } from 'typeorm';
import { MemoryExtractionStatus } from '@/server/shared/enums/memories/memory-extraction-status.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationAutoIngestContract } from '../contracts/conversation-auto-ingest.contract';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';
import { ConversationTargetScopeService } from '../services/conversation-target-scope.service';

@Injectable()
export class UpdateConversationUseCase {
  constructor(
    @InjectPinoLogger(UpdateConversationUseCase.name)
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    private readonly targetScope: ConversationTargetScopeService,
    @Optional() private readonly autoIngest?: ConversationAutoIngestContract,
  ) {}

  async execute({ id, ...data }: DeepPartial<ConversationEntity> & { id: UUID }): Promise<ConversationEntity> {
    this.logger.info(`Updating conversation with id ${id}`);
    if (data.title !== undefined) {
      const title = data.title.trim();
      if (!title || title.length > 200) throw new BadRequestException('O título da conversa deve conter entre 1 e 200 caracteres.');
      data = { ...data, title };
    }

    if (data.targetId !== undefined || data.projectId !== undefined || data.kind !== undefined) {
      const current = await this.conversationRepository.findConversationById(id);
      await this.targetScope.assertTarget({
        kind: data.kind ?? current.kind,
        targetId: (data.targetId !== undefined ? data.targetId : current.targetId) as string | null | undefined,
        projectId: (data.projectId !== undefined ? data.projectId : current.projectId) as string | null | undefined,
      });
    }
    const updated = await this.conversationRepository.updateConversation(id, data);

    // Post-chat hook: when memory extraction completes, opportunistically auto-ingest the
    // conversation into the project's default Knowledge Lab. The contract itself checks the
    // per-project opt-in and is idempotent; failures must never break the conversation update.
    if (data.memoryExtractionStatus === MemoryExtractionStatus.COMPLETED && updated.projectId && this.autoIngest) {
      try {
        await this.autoIngest.autoIngestConversationIfEnabled(updated.projectId, updated.id);
      } catch (error) {
        this.logger.warn(`Auto-ingest for conversation ${updated.id} failed (non-fatal): ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return updated;
  }
}
