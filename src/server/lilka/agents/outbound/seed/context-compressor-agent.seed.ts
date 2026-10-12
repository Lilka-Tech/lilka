import { Injectable } from '@nestjs/common';
import { CONTEXT_COMPRESSION_INPUT_PROMPT, CONTEXT_COMPRESSOR_AGENT_ID } from '@/server/shared/constants/context-compressor.constants';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';

export { CONTEXT_COMPRESSION_INPUT_PROMPT, CONTEXT_COMPRESSOR_AGENT_ID } from '@/server/shared/constants/context-compressor.constants';

/** The Hook shows its full task prompt and borrows the engine of its conversation. */
@Injectable()
export class ContextCompressorAgentSeed {
  constructor(
    private readonly query: QueryAgentsUseCase,
    private readonly create: CreateAgentUseCase,
    private readonly update: UpdateAgentUseCase,
  ) {}

  async runBootstrap() {
    const existing = (await this.query.execute()).find((agent) => agent.id === CONTEXT_COMPRESSOR_AGENT_ID);
    if (existing) {
      if (!existing.systemPrompt?.trim())
        await this.update.execute(existing.id, { systemPrompt: CONTEXT_COMPRESSION_INPUT_PROMPT }, { nativeIdentityMigration: true });
      return;
    }
    await this.create.execute(
      {
        id: CONTEXT_COMPRESSOR_AGENT_ID,
        name: 'Context Compressor',
        description: 'Summarizes conversation context when called by a visible compression Hook. Its default Hook uses the conversation engine.',
        type: AgentType.SYSTEM,
        systemPrompt: CONTEXT_COMPRESSION_INPUT_PROMPT,
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        skillUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
        contextStrategy: AgentContextStrategy.SLIDING_WINDOW,
        injectSkillMarkdown: false,
        injectKnowledgeContext: false,
        injectProjectMemory: false,
        injectUserMemory: false,
        temperature: 0.2,
        toolCallPermissions: [],
      },
      { nativeIdentityMigration: true },
    );
  }
}
