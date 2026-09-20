import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AcpRegistryBindingsService } from '@/server/lilka/acps/domain/services/acp-registry-bindings.service';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { isDecisionOnly } from '@/server/lilka/cognitive-runtime/domain/services/execution-strategy';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { QueryModelsByIdsUseCase } from '@/server/lilka/models/domain/use-cases/query-models-by-ids.use-case';
import { ProjectRuntimeContextPolicyService } from '@/server/lilka/system-behaviors/application/services/project-runtime-context-policy.service';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import type { CognitivePolicy } from '@/server/shared/types/cognitive-policy';
import type { ResolvedExecutionEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';
import { AgentContract } from '../../domain/contracts/agent.contract';

@Injectable()
export class AgentAdapter implements AgentContract {
  constructor(
    @InjectPinoLogger(AgentAdapter.name)
    private readonly logger: PinoLogger,
    private readonly queryAgentByIdUseCase: QueryAgentByIdUseCase,
    private readonly acpBindings: AcpRegistryBindingsService,
    @Optional() private readonly projectRuntimeContextPolicy?: ProjectRuntimeContextPolicyService,
    @Optional() private readonly queryModelsByIds?: QueryModelsByIdsUseCase,
  ) {}

  private async hydrateProjectPolicyEngines(agent: AgentEntity & { model: ModelEntity | null }, policy: CognitivePolicy): Promise<ResolvedExecutionEntry[]> {
    const hydrated = [...(agent.resolvedCognitiveEngines ?? [])];
    const known = new Set(hydrated.map((entry) => `${entry.type}:${entry.id}`));
    if (agent.model) known.add(`model:${agent.model.id}`);
    const modelIds: string[] = [];
    for (const route of Object.values(policy.routes ?? {})) {
      for (const ref of route?.engines ?? []) {
        const key = `${ref.kind}:${ref.id}`;
        if (known.has(key)) continue;
        if (ref.kind === 'model') modelIds.push(ref.id);
        known.add(key);
      }
    }
    if (modelIds.length && this.queryModelsByIds) {
      for (const entity of await this.queryModelsByIds.execute(modelIds)) {
        hydrated.push({ type: 'model', id: entity.id, entity });
      }
    }
    return hydrated;
  }

  private usesExternalAcp(agent: AgentEntity): boolean {
    return [AgentType.ACP, AgentType.SYSTEM].includes(agent.type) || Boolean(agent.acpCommand || agent.acpProvider);
  }

  private async resolveExecutionAgent(agent: AgentEntity): Promise<AgentEntity & { model: ModelEntity | null }> {
    if (!agent.model && !this.usesExternalAcp(agent)) throw new Error(`Agent ${agent.id} has no model configured`);
    return (await this.acpBindings.resolveAgent(agent)) as AgentEntity & { model: ModelEntity | null };
  }

  async queryAgentById(id: string): Promise<AgentEntity & { model: ModelEntity | null }> {
    this.logger.info(`id=${id}`);
    try {
      const agent = await this.queryAgentByIdUseCase.execute(id as UUID);
      if (!agent) {
        this.logger.debug(`completed (not found)`);
        throw new Error(`Agent ${id} not found`);
      }
      const policyBacked = Boolean(agent.cognitivePolicy) && !agent.model && !this.usesExternalAcp(agent);
      const resolved = isDecisionOnly(agent) || policyBacked ? (agent as AgentEntity & { model: ModelEntity | null }) : await this.resolveExecutionAgent(agent);
      const projectId = resolved.scopeProjectId ?? null;
      const projectPolicy =
        resolved.cognitivePolicy == null && this.projectRuntimeContextPolicy && projectId
          ? await this.projectRuntimeContextPolicy.resolveEffectivePolicy(resolved, projectId)
          : null;
      if (!projectPolicy) {
        if (!resolved.cognitivePolicy) return resolved;
        const resolvedCognitiveEngines = await this.hydrateProjectPolicyEngines(resolved, resolved.cognitivePolicy);
        if (resolvedCognitiveEngines.length === (resolved.resolvedCognitiveEngines?.length ?? 0)) return resolved;
        return { ...resolved, resolvedCognitiveEngines };
      }
      const cognitivePolicy = resolved.cognitivePolicy ?? projectPolicy;
      const resolvedCognitiveEngines = await this.hydrateProjectPolicyEngines(resolved, cognitivePolicy);
      return { ...resolved, cognitivePolicy, resolvedCognitiveEngines };
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      throw error;
    }
  }
}
