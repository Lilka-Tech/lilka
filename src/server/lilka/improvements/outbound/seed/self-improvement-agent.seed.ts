import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { SELF_IMPROVEMENT_SYSTEM_PROMPT } from './self-improvement-agent.prompt';

export const SELF_IMPROVEMENT_AGENT_NAME = 'Self-Improvement';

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
    this.logger.info('Seeding Self-Improvement agent');
    const agents = await this.queryAgentsUseCase.execute();
    const existing = agents.find((a) => a.name === SELF_IMPROVEMENT_AGENT_NAME);

    if (existing) {
      await this.updateAgentUseCase.execute(existing.id, {
        systemPrompt: SELF_IMPROVEMENT_SYSTEM_PROMPT,
        toolUseMode: AgentCapabilityMode.DIRECT,
        skillUseMode: AgentCapabilityMode.DIRECT,
        mcpUseMode: AgentCapabilityMode.DIRECT,
      });
      this.logger.info('Self-Improvement agent updated');
      return;
    }

    await this.createAgentUseCase.execute({
      name: SELF_IMPROVEMENT_AGENT_NAME,
      description: 'Internal agent that evaluates interaction signals and proposes improvements to agents, skills, and memories.',
      systemPrompt: SELF_IMPROVEMENT_SYSTEM_PROMPT,
      temperature: 0.3,
      reasoningEffort: 0.7,
      toolUseMode: AgentCapabilityMode.DIRECT,
      skillUseMode: AgentCapabilityMode.DIRECT,
      mcpUseMode: AgentCapabilityMode.DIRECT,
    });
    this.logger.info('Self-Improvement agent created');
  }
}
