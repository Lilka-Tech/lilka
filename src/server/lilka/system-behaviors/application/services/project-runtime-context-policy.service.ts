import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { DecisionModelEntity } from '@/server/lilka/cognitive-runtime/domain/entities/decision-model.entity';
import { resolvePromptDecisionModelAliases } from '@/server/shared/cognitive/decision-model-id-alias';
import { type EffectiveCognitivePolicy, resolveEffectiveCognitivePolicy } from '@/server/shared/cognitive/effective-cognitive-policy';
import { mergeRuntimeBehaviorSnapshots } from '@/server/shared/cognitive/merge-runtime-behavior-snapshots';
import { createProjectRuntimeBasePolicy } from '@/server/shared/cognitive/project-runtime-base-policy';
import { applyProjectRuntimeContextPolicy } from '@/server/shared/cognitive/project-runtime-context-policy';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import type { AgentRuntimeProfileId } from '@/server/shared/types/agent-runtime-behavior';
import {
  isRuntimeContextBehaviorKey,
  type RuntimeContextBehaviorKey,
  type RuntimeContextBehaviorSnapshot,
} from '@/server/shared/types/runtime-context-behavior';
import { SystemBehaviorService } from './system-behavior.service';

@Injectable()
export class ProjectRuntimeContextPolicyService {
  private jevModelIdCache: string | null | undefined;

  constructor(
    @Optional() private readonly behaviors?: SystemBehaviorService,
    @Optional() @InjectRepository(DecisionModelEntity) private readonly decisionModels?: Repository<DecisionModelEntity>,
  ) {}

  async resolveEffectivePolicy(agent: AgentEntity, projectId?: string | null): Promise<EffectiveCognitivePolicy> {
    const agentPolicy = agent.cognitivePolicy ?? createProjectRuntimeBasePolicy();
    if (!projectId || !this.behaviors) return resolveEffectiveCognitivePolicy({ agent: agentPolicy });
    const listed = await this.behaviors.list(projectId);
    const jevDecisionModelId = await this.resolveJevDecisionModelId();
    const projectPolicy = this.projectPolicy(agent, listed, jevDecisionModelId);
    const effective = resolveEffectiveCognitivePolicy({ agent: agentPolicy, project: projectPolicy });
    await this.appendUnavailableDecisionDiagnostics(effective);
    return effective;
  }

  private projectPolicy(
    agent: AgentEntity,
    listed: Awaited<ReturnType<SystemBehaviorService['list']>>,
    jevDecisionModelId: string | null,
  ) {
    const engineDenylist = listed.find((item) => item.key === 'engine-denylist');
    const mergedSnapshots = mergeRuntimeBehaviorSnapshots(
      this.snapshotsFromListed(listed, jevDecisionModelId),
      (agent.runtimeProfile as AgentRuntimeProfileId | null | undefined) ?? 'inherit',
      agent.runtimeBehaviorOverrides ?? null,
      { agentModelId: agent.model?.id ?? null },
    );
    const denylist = engineDenylist ? { enabled: engineDenylist.enabled, prompts: engineDenylist.prompts ?? {} } : undefined;
    return applyProjectRuntimeContextPolicy(agent, mergedSnapshots, denylist, { jevDecisionModelId });
  }

  async resolveEffectivePolicySummary(agent: AgentEntity, projectId?: string | null) {
    const policy = await this.resolveEffectivePolicy(agent, projectId);
    const loopEngine = policy.routes.loop?.engines[0];
    const toolEngine = policy.routes.tool_selection?.engines[0];
    return {
      controller: policy.controller,
      memoryRetrieval: policy.memory.retrieval,
      knowledgeRetrieval: policy.knowledge.retrieval,
      toolFilter: policy.toolFilter ?? null,
      hasSubagentRoute: Boolean(policy.routes.subagent_selection),
      loopEngine: loopEngine ? { kind: loopEngine.kind, ref: loopEngine.id } : { kind: 'none' as const, ref: null },
      toolRoutingEngine: toolEngine ? { kind: toolEngine.kind, ref: toolEngine.id } : { kind: 'none' as const, ref: null },
      effectivePolicyHash: policy.effectivePolicyHash,
      provenance: policy.provenance,
      compatibilityDiagnostics: policy.compatibilityDiagnostics,
    };
  }

  private async appendUnavailableDecisionDiagnostics(policy: EffectiveCognitivePolicy): Promise<void> {
    if (!this.decisionModels) return;
    for (const [operation, route] of Object.entries(policy.routes)) {
      for (const engine of route?.engines ?? []) {
        if (engine.kind !== 'decision') continue;
        const available = await this.decisionModels.findOne({ where: { id: engine.id } });
        if (!available)
          policy.compatibilityDiagnostics.push({
            code: 'decision_provider_unavailable',
            operation: operation as keyof typeof policy.routes,
            message: `${operation} references unavailable decision provider ${engine.id}`,
          });
      }
    }
  }

  private async resolveJevDecisionModelId(): Promise<string | null> {
    if (this.jevModelIdCache !== undefined) return this.jevModelIdCache;
    if (!this.decisionModels) {
      this.jevModelIdCache = null;
      return null;
    }
    const row = await this.decisionModels.findOne({ where: { backendKind: DecisionBackendKind.JEV } });
    this.jevModelIdCache = row?.id ?? null;
    return this.jevModelIdCache;
  }

  private snapshotsFromListed(listed: Awaited<ReturnType<SystemBehaviorService['list']>>, jevDecisionModelId: string | null) {
    const snapshots: Partial<Record<RuntimeContextBehaviorKey, RuntimeContextBehaviorSnapshot>> = {};
    for (const item of listed) {
      if (!isRuntimeContextBehaviorKey(item.key)) continue;
      const prompts = resolvePromptDecisionModelAliases(item.prompts ?? {}, jevDecisionModelId);
      snapshots[item.key] = { enabled: item.enabled, prompts };
    }
    return snapshots;
  }
}
