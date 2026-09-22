import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { withConfiguredInvocation } from '@/server/shared/modules/ai/cognitive-execution-policy';
import { DecisionModelRegistryService, type ResolvedDecisionModel } from '../../application/services/decision-model-registry.service';
import { DecisionTelemetryService } from '../../application/services/decision-telemetry.service';
import { assertDecisionRequestSupported } from '../contracts/decision-model.contract';
import type { CognitiveEngineRef, CognitiveFallbackTrigger, CognitiveOperation, CognitiveRoute } from '../types/cognitive-policy.types';
import {
  choiceOptions,
  DECISION_DOMAINS,
  type DecisionDivergence,
  type DecisionDomain,
  type DecisionPolicy,
  type DecisionRequest,
  type DecisionResult,
  type DecisionSpace,
  type MemoryScopeCandidate,
  ROUTING_ACTION_INVOKE_TOOL,
  ROUTING_ACTION_SYSTEM_2,
  ROUTING_ACTION_UNSUPPORTED,
  type RuntimeStateSnapshot,
  type ShadowDecisionRecord,
  type SubagentCandidate,
} from '../types/decision.types';
import { CognitiveOperationUnsupportedError } from './cognitive-operation-error';
import { DECISION_OPERATION } from './cognitive-policy';
import { DecisionCandidateBuilderService } from './decision-candidate-builder.service';
import { DEFAULT_DECISION_TIMEOUT_MS, withDecisionDeadline } from './decision-deadline';
import { DecisionMaterializationService } from './decision-materialization.service';
import { DecisionValidationService } from './decision-validation.service';
import { decisionHasAuthority, hasDecisionCapabilities } from './execution-strategy';
import { projectRuntimeDecisionState, RuntimeStateBuilderService, type RuntimeStateInput } from './runtime-state-builder.service';

export type ShadowDecisionContext = {
  agent: AgentEntity;
  goal?: string;
  availableTools: Array<{ name: string; description: string }>;
  conversationId?: string;
  taskId?: string;
  stepId?: string;
  agencyId?: string;
  projectId?: string;
  modelCallId?: string;
  traceId?: string | null;
  toolPermissionCount: number;
  availableAgents?: SubagentCandidate[];
  memoryCandidates?: MemoryScopeCandidate[];
  abortSignal?: AbortSignal;
};

export type DomainCycleInput = {
  agent: AgentEntity;
  operationOverride?: { domain: 'knowledge_gate'; operation: 'context_selection' };
  domain: DecisionDomain;
  state: RuntimeStateSnapshot;
  traceId?: string | null;
  modelCallId?: string;
  abortSignal?: AbortSignal;
  context?: { selectedToolName?: string };
  /** Obtain runtime facts again immediately before accepting a decision. */
  refreshState?: () => RuntimeStateSnapshot | Promise<RuntimeStateSnapshot>;
};

export type DomainCycleOutcome = {
  domain: DecisionDomain;
  result?: DecisionResult;
  space?: ShadowDecisionRecord['space'];
  state: RuntimeStateSnapshot;
  materialized: boolean;
  fallbackSystem2: boolean;
  unsupportedReason?: string;
  shadowOnly: boolean;
  escalationOperation?: CognitiveOperation;
};

type PolicySelection = {
  state: RuntimeStateSnapshot;
  space: DecisionSpace;
  result: DecisionResult;
  escalationOperation?: undefined;
};
type PolicyEscalation = {
  state: RuntimeStateSnapshot;
  escalationOperation: CognitiveOperation;
  result?: undefined;
  space?: undefined;
};

@Injectable()
export class DecisionOrchestratorService {
  private readonly validation = new DecisionValidationService();
  private readonly materialization = new DecisionMaterializationService();

  constructor(
    private readonly runtimeStateBuilder: RuntimeStateBuilderService,
    private readonly candidateBuilder: DecisionCandidateBuilderService,
    private readonly registry: DecisionModelRegistryService,
    private readonly telemetry: DecisionTelemetryService,
    @InjectPinoLogger(DecisionOrchestratorService.name)
    private readonly logger: PinoLogger,
  ) {}

  private readonly defaultThreshold = 0.7;

  shouldParticipate(agent: AgentEntity): boolean {
    return hasDecisionCapabilities(agent);
  }

  shouldRunShadow(agent: AgentEntity): boolean {
    return !decisionHasAuthority(agent) && this.shouldParticipate(agent);
  }

  isDomainEnabled(agent: AgentEntity, domain: DecisionDomain): boolean {
    if (agent.cognitivePolicy)
      return (domain === 'tool_routing' && agent.cognitivePolicy.controller === 'closed') || Boolean(agent.cognitivePolicy.routes[DECISION_OPERATION[domain]]);
    const enabled = agent.decisionPolicy?.enabledDomains;
    if (!enabled || enabled.length === 0) return true;
    return enabled.includes(domain);
  }

  resolveThreshold(agent: AgentEntity, domain: DecisionDomain): number {
    const policy = agent.decisionPolicy as DecisionPolicy | null | undefined;
    return policy?.thresholds?.[domain] ?? policy?.thresholds?.default ?? this.defaultThreshold;
  }

  buildState(input: RuntimeStateInput): RuntimeStateSnapshot {
    return this.runtimeStateBuilder.build(input satisfies RuntimeStateInput);
  }

  /** Inspection and inference share candidates, state projection, credentials and deadlines. */
  private policyRequest(
    input: DomainCycleInput,
    state: RuntimeStateSnapshot,
    space: DecisionSpace,
    resolved: { backendConfig?: DecisionRequest['backendConfig']; externalModelId?: string; apiKey?: string },
    timeoutMs: number,
  ): DecisionRequest {
    return {
      domain: input.domain,
      state: projectRuntimeDecisionState(state, input.domain),
      space,
      backendConfig: resolved.backendConfig,
      externalModelId: resolved.externalModelId,
      apiKey: resolved.apiKey,
      timeoutMs,
    };
  }

  async inspectOperation(input: DomainCycleInput, operation: CognitiveOperation) {
    const route = input.agent.cognitivePolicy?.routes[operation];
    if (!route?.engines.length) return null;
    const resolved = await this.registry.resolveEngine(route.engines[0]!);
    if (!resolved?.adapter.inspectRequest) throw new CognitiveOperationUnsupportedError(operation, 'contract_unavailable');
    const fullSpace = this.candidateBuilder.build(input.domain, input.state, input.context);
    const space =
      operation === 'tool_selection' && input.agent.cognitivePolicy?.controller === 'closed'
        ? { ...fullSpace, questions: fullSpace.questions.filter((question) => question.id === 'tool_choice') }
        : fullSpace;
    const request = this.policyRequest(input, input.state, space, resolved, route.timeoutMs);
    const { backendConfig: _config, apiKey: _key, ...providerNeutral } = request;
    return JSON.parse(
      JSON.stringify(
        {
          contract: { providerNeutral, ...resolved.adapter.inspectRequest(request) },
          materialization: this.materialization.inspect(space),
        },
        (key, value) => (/api[-_]?key|authorization|secret|token|password/i.test(key) ? '<redacted>' : value),
      ),
    ) as { contract: unknown; materialization: unknown[] };
  }

  orderedDomains(agent: AgentEntity): DecisionDomain[] {
    const order: DecisionDomain[] = agent.cognitivePolicy
      ? ['knowledge_gate', 'memory_routing', 'tool_routing', 'workflow_transition', 'tool_args_closed', 'subagent_routing']
      : ['knowledge_gate', 'memory_routing', 'workflow_transition', 'tool_routing', 'tool_args_closed', 'subagent_routing'];
    return order.filter((domain) => this.isDomainEnabled(agent, domain) && DECISION_DOMAINS.includes(domain));
  }

  async runDomainCycle(input: DomainCycleInput): Promise<DomainCycleOutcome | null> {
    if (input.agent.cognitivePolicy) return this.runPolicyDomainCycle(input);
    if (
      !this.shouldParticipate(input.agent) ||
      !input.agent.decisionModelId ||
      (input.state.constraints?.allowSystem2 === false && input.agent.decisionMode !== DecisionMode.AUTHORITY)
    ) {
      return input.state.constraints?.allowSystem2 === false ? this.failedOutcome(input, input.state, 'system_1_unavailable') : null;
    }

    input.abortSignal?.throwIfAborted();
    const timeoutMs = input.agent.decisionPolicy?.inlineTimeoutMs ?? DEFAULT_DECISION_TIMEOUT_MS;
    const decisionModelId = input.agent.decisionModelId;
    let resolved: ResolvedDecisionModel | null;
    try {
      resolved = await withDecisionDeadline(() => this.registry.resolve(decisionModelId), timeoutMs, input.abortSignal);
    } catch (error) {
      input.abortSignal?.throwIfAborted();
      await this.telemetry.recordError({
        traceId: input.traceId,
        modelCallId: input.modelCallId,
        code: 'decision_model_resolution_failed',
        message: error instanceof Error ? error.message : String(error),
      });
      return this.failedOutcome(input, input.state, 'decision_model_resolution_failed');
    }
    if (!resolved) {
      await this.telemetry.recordError({
        traceId: input.traceId,
        modelCallId: input.modelCallId,
        code: 'decision_model_not_found',
        message: `Decision model ${input.agent.decisionModelId} not found`,
      });
      return input.state.constraints?.allowSystem2 === false ? this.failedOutcome(input, input.state, 'decision_model_not_found') : null;
    }

    input.abortSignal?.throwIfAborted();
    let state = input.state;
    let space = this.candidateBuilder.build(input.domain, state, input.context);
    const maxStaleRetries = input.agent.decisionPolicy?.maxStaleRetries ?? 1;
    const shadowOnly = input.agent.decisionMode === DecisionMode.SHADOW;
    const threshold =
      this.resolveBackendThreshold(resolved.entity.config, input.domain, this.resolveThreshold(input.agent, input.domain)) ?? this.defaultThreshold;

    const authorityRestriction = shadowOnly ? undefined : this.authorityRestriction(resolved.entity.config, input.domain, state, space);
    if (authorityRestriction) {
      await this.telemetry.recordError({
        traceId: input.traceId,
        modelCallId: input.modelCallId,
        code: 'decision_domain_unqualified',
        message: `${input.domain} is not qualified for authority on ${resolved.entity.name}: ${authorityRestriction}`,
      });
      return this.failedOutcome(input, state, authorityRestriction);
    }

    await this.telemetry.recordRequested({
      traceId: input.traceId,
      modelCallId: input.modelCallId,
      domain: space.domain,
      backend: resolved.entity.backendKind,
      state: input.state,
      space,
    });

    let result: DecisionResult | undefined;
    let valid = false;
    for (let attempt = 0; attempt <= maxStaleRetries; attempt += 1) {
      try {
        result = await this.invokeWithDeadline(
          resolved,
          {
            domain: space.domain,
            state,
            space,
            backendConfig: resolved.entity.config ?? undefined,
            externalModelId: resolved.entity.externalModelId,
            apiKey: resolved.apiKey,
            timeoutMs,
            abortSignal: input.abortSignal,
          },
          input.agent.decisionPolicy?.preferSpeculativeFanOut !== false,
        );
        input.abortSignal?.throwIfAborted();
        const freshState = input.refreshState
          ? await withDecisionDeadline(() => Promise.resolve(input.refreshState?.() ?? state), timeoutMs, input.abortSignal)
          : state;
        input.abortSignal?.throwIfAborted();
        const freshSpace = this.candidateBuilder.build(input.domain, freshState, input.context);
        const validation =
          space.candidateSetVersion === freshSpace.candidateSetVersion
            ? this.validation.revalidateBeforeMaterialize(input.domain, result, freshState, space, input.context)
            : {
                valid: false,
                stale: true,
                reason: 'candidate_set_version_mismatch',
              };
        state = freshState;
        valid = validation.valid;
        if (validation.result) result = validation.result;
        else if (!Array.isArray(result.selections)) result = { ...result, selections: [] };
        if (!validation.stale) break;
        await this.telemetry.recordStale({
          traceId: input.traceId,
          modelCallId: input.modelCallId,
          reason: validation.reason ?? 'stale',
          expectedVersion: space.candidateSetVersion,
          actualVersion: freshSpace.candidateSetVersion,
        });
        if (attempt === maxStaleRetries) result = { ...result, stale: true };
        else space = freshSpace;
      } catch (error) {
        input.abortSignal?.throwIfAborted();
        const message = error instanceof Error ? error.message : 'unknown_error';
        this.logger.warn(`Decision failed (${input.domain}): ${message}`);
        await this.telemetry.recordError({
          traceId: input.traceId,
          modelCallId: input.modelCallId,
          code: 'decision_invoke_failed',
          message,
        });
        return this.failedOutcome(input, state, 'decision_invoke_failed');
      }
    }

    if (!result) {
      return null;
    }

    const confidence = typeof result.confidence === 'number' && Number.isFinite(result.confidence) && result.confidence <= 1 ? result.confidence : 0;
    const selectsSystem2 =
      result.routingAction === ROUTING_ACTION_SYSTEM_2 ||
      (Array.isArray(result.selections) && result.selections.some((item) => item.candidateId === ROUTING_ACTION_SYSTEM_2));
    const selectsUnsupported =
      result.routingAction === ROUTING_ACTION_UNSUPPORTED ||
      (Array.isArray(result.selections) && result.selections.some((item) => item.candidateId === ROUTING_ACTION_UNSUPPORTED));
    const belowThreshold = confidence < threshold;
    const rejected = !valid || selectsSystem2 || selectsUnsupported || belowThreshold || Boolean(result.stale);
    const reason = result.stale
      ? 'stale'
      : !valid
        ? 'invalid_decision'
        : belowThreshold
          ? 'confidence'
          : selectsUnsupported
            ? 'unsupported_action'
            : 'system2_selection';
    const unsupportedReason = state.constraints?.allowSystem2 === false && rejected ? reason : undefined;
    const fallbackSystem2 = state.constraints?.allowSystem2 !== false && rejected;

    if (fallbackSystem2) {
      await this.telemetry.recordFallbackSystem2({
        traceId: input.traceId,
        modelCallId: input.modelCallId,
        domain: input.domain,
        trigger: reason,
      });
    }

    if (unsupportedReason) {
      await this.telemetry.recordError({
        traceId: input.traceId,
        modelCallId: input.modelCallId,
        code: 'system_1_only_unsupported',
        message: unsupportedReason,
      });
    }

    await this.telemetry.recordCompleted({
      traceId: input.traceId,
      modelCallId: input.modelCallId,
      result,
      space,
      state,
    });

    input.abortSignal?.throwIfAborted();
    let materialized = false;
    if (!shadowOnly && !fallbackSystem2 && !unsupportedReason && input.agent.decisionMode === DecisionMode.AUTHORITY) {
      materialized = this.tryMaterialize(input.domain, result, state);
      if (materialized) {
        await this.telemetry.recordAuthorityMaterialized({
          traceId: input.traceId,
          modelCallId: input.modelCallId,
          domain: input.domain,
        });
      }
    } else if (shadowOnly) {
      await this.telemetry.recordAuthoritySkipped({
        traceId: input.traceId,
        modelCallId: input.modelCallId,
        domain: input.domain,
        reason: 'shadow_mode',
      });
    }

    return {
      domain: input.domain,
      result,
      space,
      state,
      materialized,
      fallbackSystem2,
      unsupportedReason,
      shadowOnly,
    };
  }

  private async runPolicyDomainCycle(input: DomainCycleInput): Promise<DomainCycleOutcome | null> {
    const policy = input.agent.cognitivePolicy;
    if (!policy) return null;
    const closedRouting = input.domain === 'tool_routing' && policy.controller === 'closed';
    const operation =
      input.operationOverride?.domain === input.domain ? input.operationOverride.operation : closedRouting ? 'loop' : DECISION_OPERATION[input.domain];
    let selected = await this.runPolicyOperation(input, operation, closedRouting ? ['routing_action'] : undefined, closedRouting);
    if (!selected) return null;
    if (selected.escalationOperation)
      return {
        domain: input.domain,
        state: selected.state,
        escalationOperation: selected.escalationOperation,
        materialized: false,
        fallbackSystem2: false,
        shadowOnly: false,
      };
    if (
      closedRouting &&
      selected.result.selections.some((selection) => selection.questionId === 'routing_action' && selection.candidateId === ROUTING_ACTION_INVOKE_TOOL)
    ) {
      const tool = await this.runPolicyOperation({ ...input, state: selected.state }, 'tool_selection', ['tool_choice'], true);
      if (!tool) throw new CognitiveOperationUnsupportedError('tool_selection', 'route_missing');
      if (tool.escalationOperation)
        return {
          domain: input.domain,
          state: tool.state,
          escalationOperation: tool.escalationOperation,
          materialized: false,
          fallbackSystem2: false,
          shadowOnly: false,
        };
      selected = {
        ...tool,
        result: {
          ...tool.result,
          selections: [...selected.result.selections, ...tool.result.selections],
          confidence:
            selected.result.confidence === undefined || tool.result.confidence === undefined
              ? undefined
              : Math.min(selected.result.confidence, tool.result.confidence),
          durationMs: selected.result.durationMs + tool.result.durationMs,
        },
      };
    }
    const validation = this.validation.revalidateBeforeMaterialize(input.domain, selected.result, selected.state, selected.space, input.context);
    if (!validation.valid || !validation.result) throw new CognitiveOperationUnsupportedError(operation, validation.stale ? 'stale' : 'invalid_decision');
    const result = validation.result;
    input.abortSignal?.throwIfAborted();
    await this.telemetry.recordCompleted({
      traceId: input.traceId,
      modelCallId: input.modelCallId,
      result,
      space: selected.space,
      state: selected.state,
    });
    const shadowOnly = !decisionHasAuthority(input.agent);
    const materialized = !shadowOnly && this.tryMaterialize(input.domain, result, selected.state);
    if (materialized)
      await this.telemetry.recordAuthorityMaterialized({
        traceId: input.traceId,
        modelCallId: input.modelCallId,
        domain: input.domain,
      });
    return {
      domain: input.domain,
      state: selected.state,
      result,
      space: selected.space,
      materialized,
      fallbackSystem2: false,
      shadowOnly,
    };
  }

  private async runPolicyOperation(
    input: DomainCycleInput,
    operation: CognitiveOperation,
    questionIds?: string[],
    mandatory = false,
  ): Promise<PolicySelection | PolicyEscalation | null> {
    const policy = input.agent.cognitivePolicy;
    if (!policy) throw new CognitiveOperationUnsupportedError(operation, 'route_missing');
    const route = policy.routes[operation];
    if (!route?.engines.length) {
      if (mandatory) {
        await this.telemetry.recordCognitiveOperation({
          ...this.operationContext(input, operation),
          outcome: 'rejected',
          reason: 'route_missing',
        });
        throw new CognitiveOperationUnsupportedError(operation, 'route_missing');
      }
      await this.telemetry.recordCognitiveOperation({
        ...this.operationContext(input, operation),
        outcome: 'skipped',
        reason: 'route_missing',
      });
      return null;
    }
    for (const ref of route.engines) {
      if (policy.deniedEngines.some((denied) => denied.kind === ref.kind && denied.id === ref.id)) {
        await this.telemetry.recordCognitiveOperation({
          ...this.operationContext(input, operation),
          engine: ref,
          outcome: 'rejected',
          reason: 'engine_denied',
        });
        throw new CognitiveOperationUnsupportedError(operation, 'engine_denied', ref);
      }
    }
    let state = input.state;
    let reason: CognitiveFallbackTrigger = 'unsupported';
    let detailedReason = 'engine_unavailable';
    for (let index = 0; index < route.engines.length; index += 1) {
      const ref = route.engines[index];
      let engineName: string | undefined;
      for (let attempt = 0; attempt <= route.maxRetries; attempt += 1) {
        input.abortSignal?.throwIfAborted();
        const fullSpace = this.candidateBuilder.build(input.domain, state, input.context);
        const space = questionIds
          ? {
              ...fullSpace,
              questions: fullSpace.questions.filter((question) => questionIds.includes(question.id)),
            }
          : fullSpace;
        try {
          const accepted = await withDecisionDeadline(
            async (signal) => {
              const resolved = await this.registry.resolveEngine(ref);
              signal.throwIfAborted();
              if (!resolved) throw new CognitiveOperationUnsupportedError(operation, 'engine_unavailable', ref);
              engineName = resolved.name;
              if (!resolved.capabilities.includes('selection')) throw new CognitiveOperationUnsupportedError(operation, 'capability_unsupported', ref);
              const restriction = decisionHasAuthority(input.agent) ? this.authorityRestriction(resolved.backendConfig, input.domain, state, space) : undefined;
              if (restriction) throw new CognitiveOperationUnsupportedError(operation, restriction, ref);
              const minConfidence = this.resolveBackendThreshold(resolved.backendConfig, input.domain, route.minConfidence);
              if (minConfidence !== undefined && !resolved.capabilities.includes('confidence'))
                throw new CognitiveOperationUnsupportedError(operation, 'confidence_unsupported', ref);
              if (!space.questions.length) throw new CognitiveOperationUnsupportedError(operation, 'no_candidates', ref);
              await this.telemetry.recordCognitiveOperation({
                ...this.operationContext(input, operation),
                engine: ref,
                engineName,
                outcome: 'requested',
                summary: `${space.questions.length} closed questions`,
              });
              const result = await withConfiguredInvocation(ref, operation, () =>
                this.decideQuestions(
                  {
                    adapter: resolved.adapter,
                    entity: {
                      backendKind: resolved.backend,
                      supportsSpeculativeFanOut: resolved.supportsSpeculativeFanOut,
                    },
                  },
                  { ...this.policyRequest(input, state, space, resolved, route.timeoutMs), abortSignal: signal },
                  route.preferSpeculativeFanOut,
                  true,
                ),
              );
              signal.throwIfAborted();
              const fresh = input.refreshState ? await input.refreshState() : state;
              signal.throwIfAborted();
              const freshSpace = this.candidateBuilder.build(input.domain, fresh, input.context);
              state = fresh;
              if (fullSpace.candidateSetVersion !== freshSpace.candidateSetVersion || result.stale)
                throw new CognitiveOperationUnsupportedError(operation, 'stale', ref);
              this.validatePolicyQuestions(space, result, operation, ref);
              if (
                minConfidence !== undefined &&
                (result.confidence === undefined || !Number.isFinite(result.confidence) || result.confidence < minConfidence || result.confidence > 1)
              )
                throw new CognitiveOperationUnsupportedError(operation, 'low_confidence', ref);
              if (
                result.selections.some((selection) => selection.candidateId === ROUTING_ACTION_UNSUPPORTED || selection.candidateId === ROUTING_ACTION_SYSTEM_2)
              )
                throw new CognitiveOperationUnsupportedError(operation, 'unsupported', ref);
              if (!questionIds) {
                const validation = this.validation.revalidateBeforeMaterialize(input.domain, result, fresh, fullSpace, input.context);
                if (!validation.valid) throw new CognitiveOperationUnsupportedError(operation, validation.stale ? 'stale' : 'invalid_decision', ref);
              }
              return { result, space: fullSpace, state: fresh };
            },
            route.timeoutMs,
            input.abortSignal,
          );
          input.abortSignal?.throwIfAborted();
          await this.telemetry.recordCognitiveOperation({
            ...this.operationContext(input, operation),
            engine: ref,
            engineName,
            outcome: 'completed',
            summary: `${accepted.result.selections.length} validated selections`,
          });
          return accepted;
        } catch (error) {
          input.abortSignal?.throwIfAborted();
          detailedReason =
            error instanceof CognitiveOperationUnsupportedError
              ? error.reason
              : error instanceof Error && 'code' in error && error.code === 'invalid_decision'
                ? 'invalid_decision'
                : error instanceof Error && error.message.includes('timeout')
                  ? 'timeout'
                  : 'error';
          reason = ['low_confidence', 'invalid_decision', 'stale', 'timeout', 'error'].includes(detailedReason)
            ? (detailedReason as CognitiveFallbackTrigger)
            : 'unsupported';
          await this.telemetry.recordCognitiveOperation({
            ...this.operationContext(input, operation),
            engine: ref,
            engineName,
            outcome: 'rejected',
            reason: detailedReason,
          });
          if (attempt < route.maxRetries && route.fallbackOn.includes(reason)) {
            await this.telemetry.recordCognitiveOperation({
              ...this.operationContext(input, operation),
              engine: ref,
              engineName,
              outcome: 'retry',
              reason,
            });
            continue;
          }
          break;
        }
      }
      if (!route.fallbackOn.includes(reason)) return this.finishPolicyFailure(input, operation, route, state, ref, detailedReason, false, mandatory);
      const destination = route.engines[index + 1];
      if (destination)
        await this.telemetry.recordCognitiveOperation({
          ...this.operationContext(input, operation),
          engine: ref,
          engineName,
          destination,
          outcome: 'fallback',
          reason,
        });
    }
    return this.finishPolicyFailure(input, operation, route, state, route.engines.at(-1), detailedReason, true, mandatory);
  }

  private authorityRestriction(
    config: Record<string, unknown> | null | undefined,
    domain: DecisionDomain,
    state: RuntimeStateSnapshot,
    space: DecisionSpace,
  ): string | undefined {
    const domains = config?.authorityQualifiedDomains;
    if (Array.isArray(domains) && !domains.includes(domain)) return 'domain_unqualified';
    const maxCandidates = config?.maxCandidatesPerQuestion;
    if (
      typeof maxCandidates === 'number' &&
      Number.isInteger(maxCandidates) &&
      maxCandidates > 0 &&
      space.questions.some((question) => choiceOptions(question).length > maxCandidates)
    )
      return 'candidate_head_budget_exceeded';
    if (config?.authorityQualificationLanguage === 'en' && !this.isEnglishQualified(state.goal)) return 'language_unqualified';
    return undefined;
  }

  private isEnglishQualified(goal: string | undefined): boolean {
    if (!goal?.trim()) return false;
    // Qualification is deliberately conservative: non-ASCII letters and known
    // non-English function words abstain, while punctuation and emoji are fine.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: ASCII boundary is intentional for the English-qualified checkpoint
    if (Array.from(goal).some((character) => /[^\x00-\x7F]/u.test(character) && /\p{L}/u.test(character))) return false;
    const words = goal.toLowerCase().match(/[a-z]+/g) ?? [];
    if (
      words.some((word) =>
        new Set([
          'agora',
          'antworte',
          'archivo',
          'bonjour',
          'concluida',
          'concluido',
          'danach',
          'datei',
          'die',
          'faca',
          'fichier',
          'maintenant',
          'por',
          'tarea',
          'tarefa',
          'termine',
          'und',
        ]).has(word),
      )
    )
      return false;
    const englishSignals = new Set([
      'a',
      'after',
      'an',
      'and',
      'any',
      'are',
      'as',
      'at',
      'before',
      'by',
      'call',
      'check',
      'complete',
      'completed',
      'content',
      'do',
      'does',
      'file',
      'finish',
      'for',
      'from',
      'guide',
      'has',
      'have',
      'if',
      'in',
      'include',
      'invoke',
      'is',
      'it',
      'name',
      'now',
      'of',
      'only',
      'or',
      'please',
      'read',
      'report',
      'requested',
      'run',
      'select',
      'status',
      'task',
      'tell',
      'then',
      'the',
      'this',
      'to',
      'tool',
      'use',
      'was',
      'were',
      'whether',
      'with',
      'write',
      'you',
    ]);
    const recognized = words.filter((word) => englishSignals.has(word)).length;
    return recognized >= 2 && recognized === words.length;
  }

  private resolveBackendThreshold(
    config: Record<string, unknown> | null | undefined,
    domain: DecisionDomain,
    fallback: number | undefined,
  ): number | undefined {
    const thresholds = config?.confidenceThresholds;
    if (!thresholds || typeof thresholds !== 'object' || Array.isArray(thresholds)) return fallback;
    const threshold = (thresholds as Record<string, unknown>)[domain];
    return typeof threshold === 'number' && Number.isFinite(threshold) && threshold >= 0 && threshold <= 1 ? threshold : fallback;
  }

  private operationContext(input: DomainCycleInput, operation: CognitiveOperation) {
    return {
      traceId: input.traceId,
      modelCallId: input.modelCallId,
      operation,
      source: 'explicit' as const,
    };
  }

  private async finishPolicyFailure(
    input: DomainCycleInput,
    operation: CognitiveOperation,
    route: CognitiveRoute,
    state: RuntimeStateSnapshot,
    engine: CognitiveEngineRef | undefined,
    reason: string,
    fallbackAllowed: boolean,
    mandatory: boolean,
  ): Promise<PolicyEscalation | null> {
    if (fallbackAllowed && route.escalateTo && input.agent.cognitivePolicy?.routes[route.escalateTo]?.engines.length) {
      await this.telemetry.recordCognitiveOperation({
        ...this.operationContext(input, operation),
        engine,
        outcome: 'escalated',
        reason,
        escalationOperation: route.escalateTo,
      });
      return { state, escalationOperation: route.escalateTo };
    }
    if (!mandatory && route.onUnsupported === 'skip') {
      await this.telemetry.recordCognitiveOperation({
        ...this.operationContext(input, operation),
        engine,
        outcome: 'skipped',
        reason,
      });
      return null;
    }
    throw new CognitiveOperationUnsupportedError(operation, reason, engine);
  }

  private validatePolicyQuestions(space: DecisionSpace, result: DecisionResult, operation: CognitiveOperation, engine: CognitiveEngineRef): void {
    if (result.domain !== space.domain || !Array.isArray(result.selections))
      throw new CognitiveOperationUnsupportedError(operation, 'invalid_decision', engine);
    const answers = new Map<string, string>();
    for (const selection of result.selections) {
      const question = space.questions.find((question) => question.id === selection.questionId);
      if (!question || answers.has(selection.questionId) || !choiceOptions(question).some((option) => option.id === selection.candidateId))
        throw new CognitiveOperationUnsupportedError(operation, 'invalid_decision', engine);
      answers.set(selection.questionId, selection.candidateId);
    }
    for (const question of space.questions) {
      const active =
        !question.parentQuestionId ||
        !space.questions.some((parent) => parent.id === question.parentQuestionId) ||
        answers.get(question.parentQuestionId) === question.parentOptionId;
      if (active !== answers.has(question.id)) throw new CognitiveOperationUnsupportedError(operation, 'invalid_decision', engine);
    }
  }

  private failedOutcome(input: DomainCycleInput, state: RuntimeStateSnapshot, reason: string): DomainCycleOutcome {
    const closed = state.constraints?.allowSystem2 === false;
    return {
      domain: input.domain,
      state,
      materialized: false,
      fallbackSystem2: !closed,
      unsupportedReason: closed ? reason : undefined,
      shadowOnly: input.agent.decisionMode === DecisionMode.SHADOW,
    };
  }

  private invokeWithDeadline(resolved: ResolvedDecisionModel, request: DecisionRequest, preferFanOut: boolean): Promise<DecisionResult> {
    return withDecisionDeadline(
      (signal) => this.decideQuestions(resolved, { ...request, abortSignal: signal }, preferFanOut),
      request.timeoutMs ?? DEFAULT_DECISION_TIMEOUT_MS,
      request.abortSignal,
    );
  }

  private async decideQuestions(
    resolved: {
      adapter: ResolvedDecisionModel['adapter'];
      entity: { backendKind: string; supportsSpeculativeFanOut?: boolean };
    },
    request: DecisionRequest,
    preferFanOut: boolean,
    preserveUnknownConfidence = false,
  ): Promise<DecisionResult> {
    if (preferFanOut && resolved.entity.supportsSpeculativeFanOut !== false && resolved.adapter.supportsSpeculativeFanOut()) {
      assertDecisionRequestSupported(resolved.adapter, request);
      return resolved.adapter.decide(request);
    }
    const selections: DecisionResult['selections'] = [];
    let confidence = 1;
    let unknownConfidence = false;
    let durationMs = 0;
    let stale = false;
    const questionIds = new Set(request.space.questions.map((question) => question.id));
    for (const question of request.space.questions) {
      request.abortSignal?.throwIfAborted();
      const parentQuestionId = question.parentQuestionId;
      if (
        parentQuestionId &&
        questionIds.has(parentQuestionId ?? '') &&
        !selections.some((selection) => selection.questionId === parentQuestionId && selection.candidateId === question.parentOptionId)
      )
        continue;
      const space: DecisionSpace = {
        ...request.space,
        questions: [{ ...question, speculative: false }],
      };
      const resolvedRequest = { ...request, space };
      assertDecisionRequestSupported(resolved.adapter, resolvedRequest);
      const result = await resolved.adapter.decide(resolvedRequest);
      request.abortSignal?.throwIfAborted();
      if (result.domain !== request.domain || result.selections.some((selection) => selection.questionId !== question.id))
        throw new Error('invalid_sequential_decision');
      selections.push(...result.selections);
      confidence = Math.min(confidence, result.confidence ?? 0);
      unknownConfidence ||= result.confidence === undefined;
      durationMs += result.durationMs;
      stale ||= Boolean(result.stale);
    }
    return {
      domain: request.domain,
      selections,
      confidence: preserveUnknownConfidence && unknownConfidence ? undefined : confidence,
      durationMs,
      backend: resolved.entity.backendKind,
      stale,
      fanOutUsed: false,
    };
  }

  async runShadowDecision(context: ShadowDecisionContext): Promise<ShadowDecisionRecord | null> {
    if (!this.shouldRunShadow(context.agent)) {
      return null;
    }

    const state = this.buildState(context);
    const outcome = await this.runDomainCycle({
      agent: context.agent,
      domain: 'tool_routing',
      state,
      traceId: context.traceId,
      modelCallId: context.modelCallId,
      abortSignal: context.abortSignal,
    });

    if (!outcome?.result || !outcome.space) {
      return null;
    }

    return {
      result: outcome.result,
      space: outcome.space,
      state,
      domain: outcome.domain,
    };
  }

  compareWithActualTool(shadow: ShadowDecisionRecord, actualToolName?: string | null): DecisionDivergence {
    const shadowRoutingAction = shadow.result.routingAction;
    const shadowToolName =
      shadow.result.selectedToolName ??
      (shadowRoutingAction === ROUTING_ACTION_INVOKE_TOOL ? shadow.result.selections.find((item) => item.questionId === 'tool_choice')?.label : undefined);

    const match =
      shadowRoutingAction === ROUTING_ACTION_INVOKE_TOOL ? Boolean(actualToolName && shadowToolName && actualToolName === shadowToolName) : !actualToolName;

    return {
      domain: shadow.space.domain,
      shadowRoutingAction,
      shadowToolName,
      actualToolName: actualToolName ?? undefined,
      match,
    };
  }

  private tryMaterialize(domain: DecisionDomain, result: DecisionResult, state: RuntimeStateSnapshot): boolean {
    switch (domain) {
      case 'tool_routing':
        return Boolean(this.materialization.applyToolRouting(result));
      case 'tool_args_closed':
        return Object.keys(this.materialization.applyClosedArgs(result)).length > 0;
      case 'subagent_routing':
        return Boolean(this.materialization.applySubagentRouting(result, state.constraints?.maxParallelSubagents));
      case 'memory_routing':
        return Boolean(this.materialization.applyMemoryRouting(result));
      case 'workflow_transition':
        return Boolean(this.materialization.applyWorkflowTransition(result));
      default:
        return false;
    }
  }
}
