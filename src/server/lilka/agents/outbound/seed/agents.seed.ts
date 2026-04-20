import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';
import { DEFAULT_SYSTEM_PROMPT, TURBO_SYSTEM_PROMPT } from './agent-system.prompts';

export const DEFAULT_AGENT_NAME = 'General Assistant';
export const TURBO_AGENT_NAME = 'Turbo';

@Injectable()
export class AgentSeed implements OnApplicationBootstrap {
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
    const existing = agents.find((a) => a.name === DEFAULT_AGENT_NAME);

    if (existing) {
      await this.updateAgentUseCase.execute({
        id: existing.id,
        systemPrompt: DEFAULT_SYSTEM_PROMPT,
      });
      return;
    }

    await this.createAgentUseCase.execute({
      name: DEFAULT_AGENT_NAME,
      description: 'General-purpose assistant agent. Answers questions, helps with tasks, and runs commands.',
      systemPrompt: DEFAULT_SYSTEM_PROMPT,
      temperature: 0.7,
    });
  }

  private async seedTurboAgent() {
    const agents = await this.queryAgentsUseCase.execute();
    const existing = agents.find((a) => a.name === TURBO_AGENT_NAME);

    if (existing) {
      await this.updateAgentUseCase.execute({
        id: existing.id,
        systemPrompt: TURBO_SYSTEM_PROMPT,
      });
      return;
    }

    await this.createAgentUseCase.execute({
      name: TURBO_AGENT_NAME,
      description: 'Middleware agent that interacts with the main assistant like a human expert would, iterating until reaching the best result.',
      systemPrompt: TURBO_SYSTEM_PROMPT,
      temperature: 0.4,
    });
  }
}
