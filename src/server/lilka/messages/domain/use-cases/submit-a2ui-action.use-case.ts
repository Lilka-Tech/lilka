import type { ActionPayload } from '@a2ui/web_core/state';
import { BadRequestException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { AgentContract } from '@/server/lilka/messages/domain/contracts/agent.contract';
import { AgentCapabilityResolverService } from '@/server/lilka/messages/domain/services/agent-capability-resolver.service';
import type { UUID } from '@/server/shared/types/uuid';
import { A2uiActionAuthorizationService } from '../services/a2ui-action-authorization.service';

const SubmitA2uiActionInputSchema = z.object({
  conversationId: z.string().uuid(),
  agentId: z.string().uuid(),
  surfaceId: z.string().min(1).max(256),
  payload: z.record(z.string(), z.unknown()),
});

export type SubmitA2uiActionInput = z.infer<typeof SubmitA2uiActionInputSchema>;

export type SubmitA2uiActionResult = {
  status: 'ok';
  outcome: 'ack' | 'user_message' | 'tool';
  userMessage?: string;
  toolName?: string;
  note?: string;
};

@Injectable()
export class SubmitA2uiActionUseCase {
  constructor(
    private readonly conversations: ConversationRepository,
    private readonly agents: AgentContract,
    private readonly capabilityResolver: AgentCapabilityResolverService,
    private readonly authorization: A2uiActionAuthorizationService,
  ) {}

  async execute(raw: SubmitA2uiActionInput): Promise<SubmitA2uiActionResult> {
    const input = SubmitA2uiActionInputSchema.parse(raw);
    const conversation = await this.conversations.findConversationMetadataById(input.conversationId as UUID);
    if (!conversation) throw new BadRequestException('Conversation not found');
    await this.agents.queryAgentById(input.agentId);

    const payload = input.payload as ActionPayload;
    if (payload.surfaceId !== input.surfaceId) {
      throw new BadRequestException('surfaceId mismatch');
    }

    const capabilities = await this.capabilityResolver.resolve(input.agentId as UUID, conversation.projectId ?? undefined);
    const decision = this.authorization.authorize(payload, capabilities);
    if (!decision.ok) throw new BadRequestException(decision.message);

    switch (decision.action.kind) {
      case 'user_message':
        return { status: 'ok', outcome: 'user_message', userMessage: decision.action.text };
      case 'tool':
        return { status: 'ok', outcome: 'tool', toolName: decision.action.toolName, note: 'Tool execution must be initiated via Lilka tool pipeline.' };
      default:
        return { status: 'ok', outcome: 'ack', note: decision.action.note };
    }
  }
}
