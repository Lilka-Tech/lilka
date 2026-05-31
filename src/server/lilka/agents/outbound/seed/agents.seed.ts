import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';
import { DEFAULT_SYSTEM_PROMPT, TURBO_SYSTEM_PROMPT } from './agent-system.prompts';

@Injectable()
export class AgentSeed implements OnApplicationBootstrap {
  private readonly defaultAgentName = 'Lilka';
  private readonly turboAgentName = 'Turbo';

  constructor(
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
  ) {}

  async onApplicationBootstrap() {
    await this.seedDefaultAgent();
    await this.seedTurboAgent();
  }

  private async seedDefaultAgent() {
    const agents = await this.queryAgentsUseCase.execute();
    const existing = agents.find((a) => a.name === this.defaultAgentName);

    if (existing) {
      await this.updateAgentUseCase.execute(existing.id, {
        systemPrompt: DEFAULT_SYSTEM_PROMPT,
        toolUseMode: AgentCapabilityMode.DIRECT,
        skillUseMode: AgentCapabilityMode.DIRECT,
        mcpUseMode: AgentCapabilityMode.DIRECT,
      });
      return;
    }

    await this.createAgentUseCase.execute({
      name: this.defaultAgentName,
      description: 'General-purpose assistant agent. Answers questions, helps with tasks, and runs commands.',
      systemPrompt: DEFAULT_SYSTEM_PROMPT,
      temperature: 0.7,
      toolUseMode: AgentCapabilityMode.DIRECT,
      skillUseMode: AgentCapabilityMode.DIRECT,
      mcpUseMode: AgentCapabilityMode.DIRECT,
    });
  }

  private async seedTurboAgent() {
    const agents = await this.queryAgentsUseCase.execute();
    const existing = agents.find((a) => a.name === this.turboAgentName);

    if (existing) {
      await this.updateAgentUseCase.execute(existing.id, {
        systemPrompt: TURBO_SYSTEM_PROMPT,
        toolUseMode: AgentCapabilityMode.DIRECT,
        skillUseMode: AgentCapabilityMode.DIRECT,
        mcpUseMode: AgentCapabilityMode.DIRECT,
      });
      return;
    }

    await this.createAgentUseCase.execute({
      name: this.turboAgentName,
      description: 'Middleware agent that interacts with the main assistant like a human expert would, iterating until reaching the best result.',
      systemPrompt: TURBO_SYSTEM_PROMPT,
      temperature: 0.4,
      toolUseMode: AgentCapabilityMode.DIRECT,
      skillUseMode: AgentCapabilityMode.DIRECT,
      mcpUseMode: AgentCapabilityMode.DIRECT,
    });
  }
}
