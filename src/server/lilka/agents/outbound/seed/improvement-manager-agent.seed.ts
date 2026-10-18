import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { IMPROVEMENT_MANAGER_AGENT_ID } from '@/server/shared/constants/improvement-manager.constants';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { CreateAgentUseCase } from '../../domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '../../domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '../../domain/use-cases/update-agent.use-case';
import { IMPROVEMENT_MANAGER_PROMPT_VERSION, IMPROVEMENT_MANAGER_SYSTEM_PROMPT } from './improvement-manager-agent.prompt';

export { IMPROVEMENT_MANAGER_AGENT_ID } from '@/server/shared/constants/improvement-manager.constants';

export const IMPROVEMENT_MANAGER_AGENT_NAME = 'Improvement Manager';
export const IMPROVEMENT_MANAGER_AGENT_DESCRIPTION =
  'System agent that learns demonstrated working methods, organizes reusable domain skills after inactivity, and proposes scoped agent prompt or agency flow improvements while keeping memory ownership separate.';

const LEGACY_PROMPT_MARKERS = [
  'You are the Improvement Manager, Lilka',
  '## Core Philosophy: The Skill-First Architecture',
  '## The Evidence Standard: Zero-Speculation',
];

@Injectable()
export class ImprovementManagerAgentSeed {
  constructor(
    @InjectPinoLogger(ImprovementManagerAgentSeed.name)
    private readonly logger: PinoLogger,
    private readonly queryAgentsUseCase: QueryAgentsUseCase,
    private readonly createAgentUseCase: CreateAgentUseCase,
    private readonly updateAgentUseCase: UpdateAgentUseCase,
  ) {}

  async runBootstrap() {
    const agents = await this.queryAgentsUseCase.execute();
    const existing = agents.find((a) => a.id === IMPROVEMENT_MANAGER_AGENT_ID) ?? agents.find((a) => a.name === IMPROVEMENT_MANAGER_AGENT_NAME);
    if (existing) {
      const patch = {
        ...(existing.type !== AgentType.SYSTEM ? { type: AgentType.SYSTEM } : {}),
        ...(existing.description !== this.description ? { description: this.description } : {}),
        ...(shouldMigrateImprovementManagerPrompt(existing.systemPrompt) ? { systemPrompt: IMPROVEMENT_MANAGER_SYSTEM_PROMPT } : {}),
      };

      if (Object.keys(patch).length > 0) {
        await this.updateAgentUseCase.execute(existing.id, patch, { nativeIdentityMigration: true });
        this.logger.info('Improvement Manager agent migrated');
      }
      return;
    }

    this.logger.info('Creating Improvement Manager agent');
    await this.createAgentUseCase.execute(
      {
        id: IMPROVEMENT_MANAGER_AGENT_ID,
        name: IMPROVEMENT_MANAGER_AGENT_NAME,
        description: this.description,
        systemPrompt: IMPROVEMENT_MANAGER_SYSTEM_PROMPT,
        temperature: 0.3,
        type: AgentType.SYSTEM,
        toolUseMode: AgentCapabilityMode.DISCOVERY,
        skillUseMode: AgentCapabilityMode.DISCOVERY,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
        toolExecutionMode: ToolExecutionMode.SYNC,
      },
      { nativeIdentityMigration: true },
    );
    this.logger.info('Improvement Manager agent created');
  }

  private get description(): string {
    return IMPROVEMENT_MANAGER_AGENT_DESCRIPTION;
  }
}

export function shouldMigrateImprovementManagerPrompt(systemPrompt?: string | null): boolean {
  const prompt = systemPrompt?.trim() ?? '';
  if (!prompt) return true;
  if (prompt.includes(IMPROVEMENT_MANAGER_PROMPT_VERSION)) return false;
  // The v6 upgrade must not overwrite user edits that retain the native headings.
  if (prompt.includes('2026-10-05.learning-routing.v6')) {
    return createHash('sha256').update(prompt).digest('hex') === '0e544894a2136ded88576e6c9845cab59affb026f5cf0388813a4983e8ff1de7';
  }
  return LEGACY_PROMPT_MARKERS.every((marker) => prompt.includes(marker));
}
