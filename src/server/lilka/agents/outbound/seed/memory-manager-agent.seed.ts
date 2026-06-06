import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { MEMORY_MANAGER_SYSTEM_PROMPT } from './memory-manager-agent.prompt';

export const MEMORY_MANAGER_AGENT_NAME = 'Memory Manager';

@Injectable()
export class MemoryManagerAgentSeed implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(MemoryManagerAgentSeed.name)
    private readonly logger: PinoLogger,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
  ) {}

  async onApplicationBootstrap() {
    const agents = await this.queryAgentsUseCase.execute();
    const existing = agents.find((a) => a.name === MEMORY_MANAGER_AGENT_NAME);
    if (existing) return;

    this.logger.info('Creating Memory Manager agent');
    await this.createAgentUseCase.execute({
      name: MEMORY_MANAGER_AGENT_NAME,
      description: 'System agent that autonomously manages memories: extracts insights, consolidates, and cleans the memory store.',
      systemPrompt: MEMORY_MANAGER_SYSTEM_PROMPT,
      temperature: 0.3,
      type: AgentType.SYSTEM,
      toolUseMode: AgentCapabilityMode.DIRECT,
      skillUseMode: AgentCapabilityMode.DIRECT,
      mcpUseMode: AgentCapabilityMode.DIRECT,
    });
    this.logger.info('Memory Manager agent created');
  }
}
