import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type {
  DotAgentsDeferredTask,
  DotAgentsMemoryTaskExecutor,
  DotAgentsMemoryTaskScope,
} from '@/server/lilka/hooks/application/runtime/dotagents-memory-runtime.contract';
import type { RuntimeAction } from '@/server/lilka/hooks/application/runtime/hook-runtime-coordinator';
import { HookLifecycleActionExecutor } from '@/server/lilka/messages/outbound/adapters/hook-lifecycle-action.executor';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ModelTierResolverService, type ResolvedModelTier } from '@/server/lilka/user-settings/domain/services/model-tier-resolver.service';
import { LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';
import type { ModelTier } from '@/server/shared/dotagents/dotagents-user-config.schema';

const NO_OWNER = '00000000-0000-0000-0000-000000000000';

export interface MemoryTaskActionInput {
  task: DotAgentsDeferredTask;
  agentId: string;
  engineSource: 'agent' | 'conversation';
  tierReference?: string | null;
}

/**
 * Translates a declarative `run_agent_task` into a regular hook `agent`
 * action. The prompt file, model tier and output paths are appended to the
 * template so the executing agent knows exactly what to write.
 */
export function buildMemoryTaskAction(input: MemoryTaskActionInput): RuntimeAction | null {
  const prompt = input.task.prompt?.trim();
  if (!prompt) return null;
  const outputs = Object.entries(input.task.outputs ?? {});
  const outputBlock = outputs.length > 0 ? `\n\nOutputs:\n${outputs.map(([scope, path]) => `- ${scope}: ${path}`).join('\n')}` : '';
  const tierBlock = input.tierReference ? `\n\nModel tier: ${input.tierReference}` : '';
  return {
    id: `dotagents:${input.task.id}`,
    applicable: true,
    enabled: true,
    expression: 'true',
    config: {
      kind: 'agent',
      agent: { type: 'agent', id: input.agentId },
      engineSource: input.engineSource,
      inputTemplate: `${prompt}${tierBlock}${outputBlock}`,
      timeoutMs: 180_000,
    },
    failurePolicy: { kind: 'continue' },
  };
}

export interface MemoryTaskEngine {
  agentId: string;
  engineSource: 'agent' | 'conversation';
}

/** Runs deferred memory hook tasks through the existing agent-action executor. */
@Injectable()
export class DotAgentsMemoryTaskExecutorService implements DotAgentsMemoryTaskExecutor {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly tiers: ModelTierResolverService,
    private readonly actions: HookLifecycleActionExecutor,
  ) {}

  async execute(
    tasks: DotAgentsDeferredTask[],
    event: { projectId?: string | null; conversationId?: string | null; runId?: string | null; operationId: string },
    scope: DotAgentsMemoryTaskScope,
    state: Record<string, unknown>,
  ): Promise<void> {
    if (!event.projectId || scope.project === NO_OWNER) return;
    const fallback = await this.globalAgent();
    if (!fallback) return;
    for (const task of tasks) {
      const tier = task.modelTier ? await this.tiers.resolve(task.modelTier as ModelTier).catch(() => null) : null;
      const engine = (tier ? await this.engineForTier(tier).catch(() => null) : null) ?? {
        // Borrow the conversation engine when the tier has no executable agent.
        agentId: fallback.id,
        engineSource: 'conversation' as const,
      };
      const action = buildMemoryTaskAction({
        task,
        agentId: engine.agentId,
        engineSource: engine.engineSource,
        tierReference: tier?.reference ?? null,
      });
      if (!action) continue;
      const previous = process.env.DOTAGENTS_INTERNAL;
      process.env.DOTAGENTS_INTERNAL = '1';
      try {
        await this.actions.execute(action, event as never, scope, state);
      } finally {
        if (previous === undefined) delete process.env.DOTAGENTS_INTERNAL;
        else process.env.DOTAGENTS_INTERNAL = previous;
      }
    }
  }

  private globalAgent(): Promise<AgentEntity | null> {
    return this.dataSource.getRepository(AgentEntity).findOne({
      where: { name: LILKAGENT_NAME, scopeProjectId: IsNull() },
      order: { id: 'ASC' },
    });
  }

  /**
   * Maps a resolved tier to an executable engine: the provider/model named by
   * the tier, then an agent whose execution sequence contains that model. The
   * global lilkagent wins ties, otherwise any matching agent is used.
   */
  async engineForTier(tier: ResolvedModelTier): Promise<MemoryTaskEngine | null> {
    const provider = await this.dataSource.getRepository(ProviderEntity).findOne({ where: { name: tier.providerId } });
    if (!provider) return null;
    const model = await this.dataSource.getRepository(ModelEntity).findOne({
      where: { name: tier.modelName, provider: { id: provider.id } },
    });
    if (!model) return null;
    const agents = await this.dataSource.getRepository(AgentEntity).find({
      select: { id: true, name: true, scopeProjectId: true, executionSequence: true },
    });
    const matches = agents.filter((agent) => (agent.executionSequence ?? []).some((entry) => entry.type === 'model' && entry.id === model.id));
    if (matches.length === 0) return null;
    const chosen = matches.find((agent) => agent.name === LILKAGENT_NAME && !agent.scopeProjectId) ?? matches[0];
    return { agentId: chosen.id, engineSource: 'agent' };
  }
}
