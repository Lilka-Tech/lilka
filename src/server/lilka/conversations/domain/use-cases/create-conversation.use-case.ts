import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DeepPartial } from 'typeorm';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { TigRootService } from '@/server/lilka/tig/domain/services/tig-root.service';
import { TigReadinessService } from '@/server/lilka/tig/domain/services/tig-readiness.service';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';

@Injectable()
export class CreateConversationUseCase {
  constructor(
    @InjectPinoLogger(CreateConversationUseCase.name)
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    private readonly tigRoots: TigRootService,
    private readonly tigReadiness: TigReadinessService,
  ) {}

  async execute(data: DeepPartial<ConversationEntity>): Promise<ConversationEntity> {
    if (data.projectId) await this.tigReadiness.assertReady();
    this.logger.info(`Creating conversation with title ${data.title}`);

    // Creation is intentionally cheap: the effective workspace is provisioned
    // lazily by the central resolver on first use.
    const baselineSha = data.baselineSha ?? null;

    const tigRootId = data.tigRootId ?? (data.projectId ? (await this.tigRoots.getActiveRoot(String(data.projectId))).id : null);
    const conversation = await this.conversationRepository.createConversation({
      title: data.title,
      kind: data.kind,
      surface: data.surface ?? ConversationSurface.CHAT,
      targetId: data.targetId ?? null,
      targetName: data.targetName ?? null,
      projectId: data.projectId ?? null,
      linkedTaskId: data.linkedTaskId ?? null,
      baselineSha,
      workspaceLineageId: data.workspaceLineageId ?? null,
      workspaceRootSelection: data.workspaceRootSelection ?? null,
      tigRootId,
    });

    this.logger.info(`Conversation with id ${conversation.id} created (baselineSha=${baselineSha ?? 'none'})`);

    return conversation;
  }
}
