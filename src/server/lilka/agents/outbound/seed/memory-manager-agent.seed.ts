import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';
import { MEMORY_MANAGER_PROMPT_VERSION, MEMORY_MANAGER_SYSTEM_PROMPT } from './memory-manager-agent.prompt';

export const MEMORY_MANAGER_AGENT_NAME = 'Memory Manager';
export const MEMORY_MANAGER_AGENT_DESCRIPTION =
  'System agent that extracts scoped memories, consolidates principal profiles, resolves stale memory records, and keeps memory ownership separate from prompt and skill changes.';
const LEGACY_PROMPT_MARKERS = [
  'You are the Memory Manager, a system agent responsible for organizing, maintaining, and extracting memories in the Lilka workspace.',
  '## Core Mandate: Multi-Level Replication',
  '## Memory Judgment Model',
];

@Injectable()
export class MemoryManagerAgentSeed implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(MemoryManagerAgentSeed.name)
    private readonly logger: PinoLogger,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
  ) {}

  async onApplicationBootstrap() {
    const agents = await this.queryAgentsUseCase.execute();
    const existing = agents.find((a) => a.name === MEMORY_MANAGER_AGENT_NAME);
    if (existing) {
      const patch = {
        ...(existing.type !== AgentType.SYSTEM ? { type: AgentType.SYSTEM } : {}),
        ...(existing.description && existing.description !== this.description ? { description: this.description } : {}),
        ...(shouldMigrateMemoryManagerPrompt(existing.systemPrompt) ? { systemPrompt: MEMORY_MANAGER_SYSTEM_PROMPT } : {}),
      };

      if (Object.keys(patch).length > 0) {
        await this.updateAgentUseCase.execute(existing.id, patch);
        this.logger.info('Memory Manager agent migrated');
      }
      return;
    }

    this.logger.info('Creating Memory Manager agent');
    await this.createAgentUseCase.execute({
      name: MEMORY_MANAGER_AGENT_NAME,
      description: this.description,
      systemPrompt: MEMORY_MANAGER_SYSTEM_PROMPT,
      temperature: 0.3,
      type: AgentType.SYSTEM,
      toolUseMode: AgentCapabilityMode.DIRECT,
      skillUseMode: AgentCapabilityMode.DIRECT,
      mcpUseMode: AgentCapabilityMode.DIRECT,
      toolExecutionMode: ToolExecutionMode.SYNC,
    });
    this.logger.info('Memory Manager agent created');
  }

  private get description(): string {
    return MEMORY_MANAGER_AGENT_DESCRIPTION;
  }
}

export function shouldMigrateMemoryManagerPrompt(systemPrompt?: string | null): boolean {
  const prompt = systemPrompt?.trim() ?? '';
  if (!prompt) return true;
  if (prompt.includes(MEMORY_MANAGER_PROMPT_VERSION)) return false;
  return LEGACY_PROMPT_MARKERS.every((marker) => prompt.includes(marker));
}
