import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial } from 'typeorm';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { MemoryExtractionStatus } from '@/server/shared/enums/memories/memory-extraction-status.enum';
import { HomeDotAgentsConversationService } from '../../application/services/home-dotagents-conversation.service';
import { ConversationAutoIngestContract } from '../contracts/conversation-auto-ingest.contract';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';
import { ConversationTargetScopeService } from '../services/conversation-target-scope.service';
import { ConversationTransitionService } from '../services/conversation-transition.service';
import type { UpdateConversationInput } from '../types/update-conversation.input';
import { QueryConversationByIdUseCase } from './query-conversation-by-id.use-case';

@Injectable()
export class UpdateConversationUseCase {
  constructor(
    @InjectPinoLogger(UpdateConversationUseCase.name)
    private readonly logger: PinoLogger,
    private readonly conversationRepository: ConversationRepository,
    private readonly targetScope: ConversationTargetScopeService,
    private readonly transitions: ConversationTransitionService,
    private readonly queryConversationById: QueryConversationByIdUseCase,
    @Optional() private readonly autoIngest?: ConversationAutoIngestContract,
    @Optional() private readonly homeDotAgents?: HomeDotAgentsConversationService,
  ) {}

  async execute(input: UpdateConversationInput) {
    if (Object.hasOwn(input, 'archived')) throw new BadRequestException('Conversation archiving is no longer supported.');
    const { id, appendTransition, ...raw } = input;
    let data: DeepPartial<ConversationEntity> = { ...raw };
    this.logger.info(`Updating conversation with id ${id}`);
    if (data.title !== undefined) {
      const title = data.title.trim();
      if (!title || title.length > 200) throw new BadRequestException('O título da conversa deve conter entre 1 e 200 caracteres.');
      data = { ...data, title };
    }

    const needsPrior = data.targetId !== undefined || data.projectId !== undefined || data.kind !== undefined || appendTransition !== undefined;
    const prior = needsPrior ? await this.conversationRepository.findConversationMetadataById(id) : null;

    if (data.targetId !== undefined || data.projectId !== undefined || data.kind !== undefined) {
      await this.targetScope.assertTarget({
        kind: data.kind ?? prior!.kind,
        targetId: (data.targetId !== undefined ? data.targetId : prior!.targetId) as string | null | undefined,
        projectId: (data.projectId !== undefined ? data.projectId : prior!.projectId) as string | null | undefined,
      });
    }

    if (prior) {
      let transitionLog = this.transitions.list(prior);
      const baseConversation = () => ({ ...prior, transitionLog });
      let latestId: string | null | undefined;
      const transitionAnchor = async () => {
        if (latestId === undefined) latestId = await this.conversationRepository.findLatestMessageId(id);
        return latestId;
      };

      if (data.targetId !== undefined && data.targetId !== prior.targetId && prior.kind === ConversationKind.AGENT) {
        // ACP option IDs/values belong to the selected agent's backend. Keeping
        // Cursor selections when switching to OpenCode overrides its defaults.
        data = { ...data, acpOptions: null };
        const from = prior.targetName?.trim() || 'Previous agent';
        const to = (typeof data.targetName === 'string' ? data.targetName : prior.targetName)?.trim() || 'New agent';
        if (from !== to) {
          transitionLog = this.transitions.append(baseConversation(), { kind: 'agent-switch', from, to, afterMessageId: await transitionAnchor() }, []);
        }
      }

      if (appendTransition) {
        transitionLog = this.transitions.append(
          baseConversation(),
          { ...appendTransition, afterMessageId: appendTransition.afterMessageId ?? (await transitionAnchor()) },
          [],
        );
      }

      if (transitionLog.length !== this.transitions.list(prior).length) {
        data = { ...data, transitionLog };
      }
    }

    const updated = await this.conversationRepository.updateConversation(id, data, { includeMessages: false });

    if (data.memoryExtractionStatus === MemoryExtractionStatus.COMPLETED && updated.projectId && this.autoIngest) {
      try {
        await this.autoIngest.autoIngestConversationIfEnabled(updated.projectId, updated.id);
      } catch (error) {
        this.logger.warn(`Auto-ingest for conversation ${updated.id} failed (non-fatal): ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    if (!updated.projectId && this.homeDotAgents) {
      await this.homeDotAgents.projectHomeConversation(updated.id).catch((error) => {
        this.logger.warn(`Failed projecting updated Home conversation ${updated.id} to ~/.agents: ${error instanceof Error ? error.message : String(error)}`);
      });
    }

    return this.queryConversationById.execute(id);
  }
}
