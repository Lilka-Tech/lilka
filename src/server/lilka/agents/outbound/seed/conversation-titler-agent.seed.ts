import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { CONVERSATION_TITLE_PROMPT } from '@/server/shared/types/system-behavior';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';
import { resolveUniqueConfiguredModelId } from './memory-manager-agent.seed';

export const CONVERSATION_TITLER_AGENT_NAME = 'Conversation Titler';

@Injectable()
export class ConversationTitlerAgentSeed implements OnApplicationBootstrap {
  constructor(
    private readonly queryAgents: QueryAgentsUseCase,
    private readonly createAgent: CreateAgentUseCase,
    private readonly updateAgent: UpdateAgentUseCase,
  ) {}

  async onApplicationBootstrap() {
    const agents = await this.queryAgents.execute();
    const existing = agents.find((agent) => agent.name === CONVERSATION_TITLER_AGENT_NAME);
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
        name: CONVERSATION_TITLER_AGENT_NAME,
        description: 'Creates concise conversation titles only when invoked by a visible project trigger.',
        type: AgentType.SYSTEM,
        systemPrompt: CONVERSATION_TITLE_PROMPT,
        toolUseMode: AgentCapabilityMode.DIRECT,
        temperature: 0.2,
        ...(modelId ? { modelId } : {}),
      },
      { nativeIdentityMigration: true },
    );
  }
}
