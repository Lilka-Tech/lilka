import { Injectable } from '@nestjs/common';
import { resolveUniqueResourceName } from '@/server/lilka/shared/domain/resource-name-uniqueness';
import { CONVERSATION_TITLER_AGENT_ID } from '@/server/shared/constants/conversation-titler.constants';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';
import { resolveUniqueConfiguredModelId } from './memory-manager-agent.seed';

const CONVERSATION_TITLE_PROMPT = `You are the Conversation Titler for Lilka. The trigger input contains the conversation ID. Read that exact persisted conversation, choose a specific title under 80 characters that reflects the user's goal, then call update_conversation_title exactly once. Preserve important project or ticket identifiers. Do not use quotes, markdown, trailing punctuation, or generic titles. If there is no meaningful request, do not rename it.`;

export const CONVERSATION_TITLER_AGENT_NAME = 'Conversation Titler';

export { CONVERSATION_TITLER_AGENT_ID } from '@/server/shared/constants/conversation-titler.constants';

@Injectable()
export class ConversationTitlerAgentSeed {
  constructor(
    private readonly queryAgents: QueryAgentsUseCase,
    private readonly createAgent: CreateAgentUseCase,
    private readonly updateAgent: UpdateAgentUseCase,
  ) {}

  async runBootstrap() {
    const agents = await this.queryAgents.execute();
    // Hooks address the canonical ID. A matching display name does not confer native ownership.
    const existing = agents.find((agent) => agent.id === CONVERSATION_TITLER_AGENT_ID);
    if (existing) {
      const patch: { systemPrompt?: string; type?: AgentType } = {};
      if (!existing.systemPrompt?.trim()) patch.systemPrompt = CONVERSATION_TITLE_PROMPT;
      if (existing.type !== AgentType.SYSTEM) patch.type = AgentType.SYSTEM;
      if (Object.keys(patch).length) await this.updateAgent.execute(existing.id, patch, { nativeIdentityMigration: true });
      return;
    }
    const modelId = resolveUniqueConfiguredModelId(agents);
    await this.createAgent.execute(
      {
        id: CONVERSATION_TITLER_AGENT_ID,
        name: resolveUniqueResourceName(CONVERSATION_TITLER_AGENT_NAME, agents),
        description: 'Creates concise conversation titles only when invoked by a visible project trigger.',
        type: AgentType.SYSTEM,
        systemPrompt: CONVERSATION_TITLE_PROMPT,
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        temperature: 0.2,
        ...(modelId ? { modelId } : {}),
      },
      { nativeIdentityMigration: true },
    );
  }
}
