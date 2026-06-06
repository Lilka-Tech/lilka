import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { IMPROVEMENT_MANAGER_SYSTEM_PROMPT } from './self-improvement-agent.prompt';

export const IMPROVEMENT_MANAGER_AGENT_NAME = 'Improvement Manager';
const LEGACY_NAMES = ['Self-Improvement'];

@Injectable()
export class SelfImprovementAgentSeed implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(SelfImprovementAgentSeed.name)
    private readonly logger: PinoLogger,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
  ) {}

  async onApplicationBootstrap() {
    const agents = await this.queryAgentsUseCase.execute();
    const existing = agents.find((a) => a.name === IMPROVEMENT_MANAGER_AGENT_NAME) ?? agents.find((a) => LEGACY_NAMES.includes(a.name));

    if (existing) {
      // Migrate legacy name but don't overwrite user edits to prompt
      if (existing.name !== IMPROVEMENT_MANAGER_AGENT_NAME) {
        await this.updateAgentUseCase.execute(existing.id, {
          name: IMPROVEMENT_MANAGER_AGENT_NAME,
          type: AgentType.SYSTEM,
        });
        this.logger.info('Improvement Manager agent migrated from legacy name');
      }
      return;
    }

    this.logger.info('Creating Improvement Manager agent');
    await this.createAgentUseCase.execute({
      name: IMPROVEMENT_MANAGER_AGENT_NAME,
      description: 'System agent that reviews interactions and proposes improvements to agents, skills, memories, and workflows.',
      systemPrompt: IMPROVEMENT_MANAGER_SYSTEM_PROMPT,
      temperature: 0.3,
      reasoningEffort: 0.7,
      type: AgentType.SYSTEM,
      toolUseMode: AgentCapabilityMode.DIRECT,
      skillUseMode: AgentCapabilityMode.DIRECT,
      mcpUseMode: AgentCapabilityMode.DIRECT,
    });
    this.logger.info('Improvement Manager agent created');
  }
}
