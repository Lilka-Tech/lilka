import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { IMPROVEMENT_MANAGER_PROMPT_VERSION, IMPROVEMENT_MANAGER_SYSTEM_PROMPT } from './self-improvement-agent.prompt';

export const IMPROVEMENT_MANAGER_AGENT_NAME = 'Improvement Manager';
export const IMPROVEMENT_MANAGER_AGENT_DESCRIPTION =
  'System agent that evaluates interaction signals and proposes reviewable improvements to agent prompts, reusable skill packages, and agency execution flows while leaving memory ownership to Memory Manager.';
const LEGACY_NAMES = ['Self-Improvement'];
const LEGACY_PROMPT_MARKERS = [
  'You are a Self-Improvement evaluator agent',
  '- **memory**: When a lesson should be stored for future reference',
  '- For memory changes, provide title and content',
  '- Prefer creating memories for small lessons',
];
const MANAGED_PROMPT_MARKERS = [
  "You are the Improvement Manager, Lilka's system agent",
  '## Skill Lifecycle Rule',
  'Every concrete work type should become skill-backed behavior.',
];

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
      const patch = {
        ...(existing.name !== IMPROVEMENT_MANAGER_AGENT_NAME ? { name: IMPROVEMENT_MANAGER_AGENT_NAME } : {}),
        ...(existing.type !== AgentType.SYSTEM ? { type: AgentType.SYSTEM } : {}),
        ...(existing.description && existing.description !== this.description ? { description: this.description } : {}),
        ...(shouldMigrateImprovementManagerPrompt(existing.systemPrompt) ? { systemPrompt: IMPROVEMENT_MANAGER_SYSTEM_PROMPT } : {}),
      };

      if (Object.keys(patch).length > 0) {
        await this.updateAgentUseCase.execute(existing.id, {
          ...patch,
        });
        this.logger.info('Improvement Manager agent migrated');
      }
      return;
    }

    this.logger.info('Creating Improvement Manager agent');
    await this.createAgentUseCase.execute({
      name: IMPROVEMENT_MANAGER_AGENT_NAME,
      description: this.description,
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

  private get description(): string {
    return IMPROVEMENT_MANAGER_AGENT_DESCRIPTION;
  }
}

export function shouldMigrateImprovementManagerPrompt(systemPrompt?: string | null): boolean {
  const prompt = systemPrompt?.trim() ?? '';
  if (!prompt) return true;
  if (prompt.includes(IMPROVEMENT_MANAGER_PROMPT_VERSION)) return false;
  if (LEGACY_PROMPT_MARKERS.some((marker) => prompt.includes(marker))) return true;
  return MANAGED_PROMPT_MARKERS.every((marker) => prompt.includes(marker));
}
