import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';
import {
  INVESTIGATIVE_MEMORY_CURATOR_SYSTEM_PROMPT,
  MEMORY_MANAGER_PROMPT_VERSION,
  OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT,
} from './memory-manager-agent.prompt';

export const LEGACY_MEMORY_MANAGER_AGENT_NAME = 'Memory Manager';
export const MEMORY_MANAGER_AGENT_NAME = 'Operational Memory Curator';
export const INVESTIGATIVE_MEMORY_CURATOR_AGENT_NAME = 'Investigative Memory Archivist';

const DEFINITIONS = [
  {
    name: MEMORY_MANAGER_AGENT_NAME,
    description: 'Maintains concise primary operational memory in ai-memory for server-fixed user and project scopes.',
    prompt: OPERATIONAL_MEMORY_CURATOR_SYSTEM_PROMPT,
  },
  {
    name: INVESTIGATIVE_MEMORY_CURATOR_AGENT_NAME,
    description: 'Preserves source-faithful investigative memory in MemPalace for deep retrieval.',
    prompt: INVESTIGATIVE_MEMORY_CURATOR_SYSTEM_PROMPT,
  },
] as const;

@Injectable()
export class MemoryManagerAgentSeed implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(MemoryManagerAgentSeed.name) private readonly logger: PinoLogger,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
  ) {}

  async onApplicationBootstrap() {
    const agents = await this.queryAgentsUseCase.execute();
    const bootstrapModelId = resolveUniqueConfiguredModelId(agents);
    for (const definition of DEFINITIONS) {
      const existing = agents.find((agent) => agent.name === definition.name) ??
        (definition.name === MEMORY_MANAGER_AGENT_NAME ? agents.find((agent) => agent.name === LEGACY_MEMORY_MANAGER_AGENT_NAME) : undefined);
      if (existing) {
        await this.updateAgentUseCase.execute(existing.id, {
          name: definition.name,
          type: AgentType.SYSTEM,
          description: definition.description,
          ...(shouldMigrateMemoryManagerPrompt(existing.systemPrompt) ? { systemPrompt: definition.prompt } : {}),
          ...(!existing.model && bootstrapModelId ? { modelId: bootstrapModelId } : {}),
        }, { nativeIdentityMigration: true });
        continue;
      }
      await this.createAgentUseCase.execute({
        name: definition.name, description: definition.description, systemPrompt: definition.prompt, temperature: 0.2,
        type: AgentType.SYSTEM, toolUseMode: AgentCapabilityMode.DIRECT, skillUseMode: AgentCapabilityMode.DIRECT,
        mcpUseMode: AgentCapabilityMode.DIRECT, toolExecutionMode: ToolExecutionMode.SYNC,
        ...(bootstrapModelId ? { modelId: bootstrapModelId } : {}),
      }, { nativeIdentityMigration: true });
      this.logger.info({ agentName: definition.name }, 'Memory curator agent created');
    }
  }
}

export function shouldMigrateMemoryManagerPrompt(systemPrompt?: string | null): boolean {
  return !(systemPrompt?.trim() ?? '').includes(MEMORY_MANAGER_PROMPT_VERSION);
}

export function resolveUniqueConfiguredModelId(agents: Array<{ model?: { id?: string } | null }>): string | null {
  const ids = new Set(agents.map((agent) => agent.model?.id).filter((id): id is string => Boolean(id)));
  return ids.size === 1 ? (ids.values().next().value ?? null) : null;
}
