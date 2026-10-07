import { randomUUID } from 'node:crypto';
import type { ActionSurfaceExtensionBinding } from '@/server/lilka/plugins/domain/action-surface/action-surface-extension.types';
import type { ToolLifecycleEvent } from '@/server/lilka/tools/application/services/tool-hook-lifecycle.service';
import type { ActionCandidate, ActionSurfaceConfig } from '@/server/shared/types/action-surface';
import type { AgentDefaultResponse } from '@/server/shared/types/agent-default-response';
import type {
  DecisionAnswer,
  DecisionGraphDecisionNode,
  DecisionGraphNode,
  DecisionGraphQuestion,
  DecisionGraphToolPlan,
  DecisionGraphV1,
} from '@/server/shared/types/decision-graph';
import type { AssistantGenerationResult, AttachedSkillMetadata, DomainToolSet, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import { createActionSurfaceRuntime } from '../../domain/action-surface/action-provider-registry';
import type { ActionSurfaceRuntime } from '../../domain/action-surface/action-surface-runtime';
import { resolveActionSurfaceRuntimeConfig } from '../../domain/action-surface/resolve-action-surface-runtime-config';
import { buildActionPath } from '../../domain/action-surface/system-one-action-path';
import { type DecisionAnswerMap, evaluateAssembly } from '../../domain/services/decision-assembly';
import { createSystemOneGraphPreset } from '../../domain/services/system-one-graph-preset';
import { presentSystemOneResult } from '../../domain/services/system-one-result-presentation';
import type { SystemOneObservation, SystemOnePendingInput, SystemOneResumeState } from '../../domain/types/system-one-resume.types';
import { SystemOneGraphRunner } from './system-one-graph-runner';
import { isUnproductiveResult } from './system-one-result-quality';
import { SystemOneSnapshotAdapter } from './system-one-snapshot.adapter';
import { SystemOneStateAdapter } from './system-one-state.adapter';
import { SystemOneToolInvocationAdapter } from './tool-invocation.adapter';
import { type ChoiceCandidate, type ChoiceRequest, TypeSafeChoiceCodec } from './typesafe-choice.codec';
import { type DecisionQuestion, type DecisionRequest, TypeSafeQuestionCodec } from './typesafe-question.codec';

export type {
  SystemOneObservation,
  SystemOnePendingInput,
  SystemOneResumeState,
} from '../../domain/types/system-one-resume.types';

type TerminalStep = {
  text: string;
  reason: string;
  metadata: Record<string, unknown>;
  parts: MessageStreamChunk[];
};
type Choice = (request: ChoiceRequest, signal?: AbortSignal) => Promise<unknown>;
// The outcome of a decision's SINGLE provider call: either the per-question answer map
// (assembly is evaluated deterministically off this), a whole-response decode failure
// routed to the decision's `error` port, or a run-ending budget/support finish. A
// transport failure PROPAGATES (aborts the run) exactly like `graphGroup`.
type DecisionResult =
  | { kind: 'answers'; answers: DecisionAnswerMap; calls: ConcreteCalls }
  | { kind: 'error' }
  | { kind: 'finished'; reason: string; metadata?: Record<string, unknown> };
// Concrete tool calls a decision offered as options (`call:<n>` → tool + bound arguments).
type ConcreteCalls = Map<
  string,
  {
    toolName?: string;
    args: Record<string, unknown>;
    actionId?: string;
    surfaceVersion?: number;
  }
>;
// One tool plan's execution outcome, surfaced as the `plan:<id>:success|:error` port by
// the runner (Phase 3). `success`/`error` mirror the tool node's success/error effect; a
// gate/resolution failure that never ran the tool is a `finished` unavailable reference.
type DecisionPlanOutcome =
  | {
      kind: 'effect';
      planId: string;
      signalKind: 'tool_success' | 'tool_error';
    }
  | {
      kind: 'finished';
      planId: string;
      reason: string;
      metadata?: Record<string, unknown>;
    };

export type RunInput = {
  model: string;
  engineId?: string;
  systemPrompt?: string | null;
  instructionBlocks?: Parameters<SystemOneStateAdapter['compose']>[0]['instructionBlocks'];
  userMessages: string[];
  defaultResponses: AgentDefaultResponse[];
  resolveTools: () => Promise<DomainToolSet>;
  choice: Choice;
  ask?: (request: DecisionRequest, signal?: AbortSignal) => Promise<unknown>;
  /** Surfaces the encoded provider request (and decoded response / error) for trace capture. */
  onProviderExchange?: (exchange: { request: unknown; response?: unknown; error?: string }) => void | Promise<void>;
  graph?: DecisionGraphV1;
  invokeAgentTool?: (toolName: string, args: Record<string, unknown>, toolCallId: string) => Promise<unknown>;
  onToolLifecycle?: (event: ToolLifecycleEvent) => void | Promise<void>;
  signal?: AbortSignal;
  maxSteps?: number;
  contextWindowTokens?: number | null;
  workspaceRoot?: string;
  actionSurfaceConfig?: Partial<ActionSurfaceConfig> | null;
  extensionBindings?: ActionSurfaceExtensionBinding[];
  mcpExpansionBindings?: Parameters<typeof createActionSurfaceRuntime>[0]['mcpExpansionBindings'];
  attachedSkills?: AttachedSkillMetadata[];
  generationDelegate?: Parameters<typeof createActionSurfaceRuntime>[0]['generationDelegate'];
  actionRuntime?: ActionSurfaceRuntime;
  onInputRequest?: (pending: SystemOnePendingInput) => Promise<{ version: number }>;
  awaitInput?: (pending: SystemOnePendingInput) => Promise<Record<string, unknown>>;
  resume?: SystemOneResumeState;
};

/** Runs bounded choice/effect/observation turns without a generative model call. */
export class SystemOneEngineAdapter {
  private readonly codec = new TypeSafeChoiceCodec();
  private readonly questionCodec = new TypeSafeQuestionCodec();
  private readonly states = new SystemOneStateAdapter();
  private readonly snapshots = new SystemOneSnapshotAdapter();
  private readonly tools = new SystemOneToolInvocationAdapter();
  // Tool calls (tool + args) that already failed in a run, keyed by the run's observation list.
  private readonly traceCursors = new WeakMap<ActionSurfaceRuntime, number>();

  private actionTrace(input: RunInput): MessageStreamChunk[] {
    const runtime = input.actionRuntime;
    if (!runtime) return [];
    const cursor = this.traceCursors.get(runtime) ?? 0;
    this.traceCursors.set(runtime, runtime.trace.length);
    return runtime.trace.slice(cursor).map((payload) => ({
      type: 'action-surface' as const,
      eventId: randomUUID(),
      payload,
    }));
  }

  private readonly toolCallIds = new WeakMap<ActionSurfaceRuntime, string>();

  async *run(input: RunInput): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    const actionRuntime = await this.createActionRuntime(input);
    const runInput = { ...input, actionRuntime };
    const graph = runInput.graph ?? createSystemOneGraphPreset();
    return yield* this.runConfigured(runInput, graph);
  }

  private async createActionRuntime(input: RunInput): Promise<ActionSurfaceRuntime> {
    const tools = await input.resolveTools();
    const config = resolveActionSurfaceRuntimeConfig({
      persisted: input.actionSurfaceConfig,
      contextWindow: input.contextWindowTokens,
      tools,
      workspaceRoot: input.workspaceRoot,
      attachedSkills: input.attachedSkills,
      extensionBindings: input.extensionBindings,
      mcpExpansionBindings: input.mcpExpansionBindings,
    });
    const runtime = createActionSurfaceRuntime({
      resolveTools: input.resolveTools,
      userMessages: input.userMessages,
      workspaceRoot: input.workspaceRoot,
      config,
      extensionBindings: input.extensionBindings,
      mcpExpansionBindings: input.mcpExpansionBindings,
      system: 'system1',
      attachedSkills: input.attachedSkills,
      generationDelegate: input.generationDelegate,
      signal: input.signal,
      invokeTool: async (action: ActionCandidate, args: Record<string, unknown>) => {
        if (!action.toolName) throw new Error('ACTION_TOOL_UNAVAILABLE');
        const tools = await input.resolveTools();
        const tool = tools[action.toolName];
        if (!tool) throw new Error('TOOL_GRANT_REVOKED');
        const toolCallId = this.toolCallIds.get(runtime) ?? randomUUID();
        return this.tools.invoke({
          toolName: action.toolName,
          args,
          decisionSchema: await this.schemaOf(tool.inputSchema),
          resolveLiveTools: input.resolveTools,
          signal: input.signal,
          toolCallId,
          emit: input.onToolLifecycle ?? (() => {}),
          ...(input.invokeAgentTool && !tool.execute
            ? {
                delegate: () => input.invokeAgentTool!(action.toolName!, args, toolCallId),
              }
            : {}),
        });
      },
    });
    return runtime;
  }

  private async *runSurface(input: RunInput): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    const runtime = input.actionRuntime!;
    const observations = this.initialObservations(input);
    const parts: MessageStreamChunk[] = [];
    const completedActions = new Set<string>();
    const finish = (text: string, reason: string, terminal?: Record<string, unknown>): AssistantGenerationResult => ({
      text,
      finishReason: reason,
      streamParts: parts,
      providerMetadata: {
        engine: 'system-one',
        observations,
        actionSurface: runtime.trace,
        ...(terminal ? { terminal } : {}),
      },
    });
    for (;;) {
      if (input.signal?.aborted) return finish('', 'cancelled');
      const surface = await runtime.discover();
      for (const part of this.actionTrace(input)) {
        parts.push(part);
        yield part;
      }
      const snapshot = this.snapshots.build({
        tools: {},
        defaultResponses: input.defaultResponses,
        observations,
      });
      const candidates: ChoiceCandidate[] = [
        ...surface.actions
          .filter((action) => !completedActions.has(action.id))
          .map((action) => ({
            id: action.id,
            description: action.description,
          })),
        ...snapshot.candidates.filter((candidate) => candidate.id !== 'blocked'),
        ...this.resultCandidates(observations),
        {
          id: 'blocked',
          description: 'No authorized action can make progress',
        },
      ].slice(0, 255);
      const state = this.states.compose({
        systemPrompt: input.systemPrompt,
        instructionBlocks: input.instructionBlocks,
        userMessages: input.userMessages,
        observations: [...snapshot.observations, ...surface.observations],
        actionPath: buildActionPath({ observations, trace: runtime.trace }),
      });
      const request = this.codec.encodeNextAction(state, candidates, input.model);
      await input.onProviderExchange?.({ request });
      const response = await input.choice(request, input.signal);
      await input.onProviderExchange?.({ request, response });
      const selected = this.codec.decodeNextAction(response, candidates).id;
      const terminal = this.terminalDecision(selected, snapshot.actions.get(selected), observations);
      if (terminal) {
        for (const part of terminal.parts) {
          parts.push(part);
          yield part;
        }
        return finish(terminal.text, terminal.reason, terminal.metadata);
      }
      const action = surface.actions.find((candidate) => candidate.id === selected);
      if (!action) return finish('', 'unavailable_reference');
      const toolCallId = randomUUID();
      let fields: Record<string, unknown> = {};
      let args = action.fixedArgs;
      try {
        if (action.generation) fields = await runtime.generateSelectedFields(action.id, surface.version);
        args = (await runtime.validate(action.id, fields, surface.version)).args;
      } catch (error) {
        for (const part of this.actionTrace(input)) {
          parts.push(part);
          yield part;
        }
        const message = error instanceof Error ? error.message : 'ACTION_GENERATION_FAILED';
        if (action.toolName) {
          observations.push({ toolCallId, toolName: action.toolName, ok: false, error: message });
          const part: MessageStreamChunk = { type: 'tool-error', toolCallId, toolName: action.toolName, error: message };
          parts.push(part);
          yield part;
        }
        continue;
      }
      for (const part of this.actionTrace(input)) {
        parts.push(part);
        yield part;
      }
      if (action.toolName) {
        const part: MessageStreamChunk = {
          type: 'tool-call',
          toolCallId,
          toolName: action.toolName,
          input: args,
        };
        parts.push(part);
        yield part;
      }
      this.toolCallIds.set(runtime, toolCallId);
      const result = await runtime.execute(action.id, fields, surface.version);
      if (result.success && action.toolName) {
        if (action.policy.risk !== 'low' || Object.keys(action.generatedFields).length) completedActions.clear();
        else completedActions.add(action.id);
      }
      for (const part of this.actionTrace(input)) {
        parts.push(part);
        yield part;
      }
      if (action.toolName) {
        observations.push(
          result.success
            ? {
                toolCallId,
                toolName: action.toolName,
                ok: true,
                result: result.result,
                actionId: action.id,
                actionLabel: action.label,
                providerId: action.providerId,
              }
            : {
                toolCallId,
                toolName: action.toolName,
                ok: false,
                error: result.error,
                actionId: action.id,
                actionLabel: action.label,
                providerId: action.providerId,
              },
        );
        const part: MessageStreamChunk = result.success
          ? {
              type: 'tool-result',
              toolCallId,
              toolName: action.toolName,
              output: result.result,
            }
          : {
              type: 'tool-error',
              toolCallId,
              toolName: action.toolName,
              error: result.error ?? 'Action failed',
            };
        parts.push(part);
        yield part;
      }
      if (result.uncertain) return finish('', 'execution_uncertain');
    }
  }

  /**
   * Seeds the observation list a fresh run starts from. A fresh run starts with no
   * observations; on resume the caller carries the accumulated observations from prior
   * steps. The model must call a real Tool (e.g. `shell_print_work_directory`) to obtain workspace facts —
   * nothing is injected on its behalf.
   */
  private initialObservations(input: RunInput): SystemOneObservation[] {
    return input.resume ? [...input.resume.observations] : [];
  }

  private async *runConfigured(input: RunInput, graph: DecisionGraphV1): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    if (graph.nodes.some((node) => node.kind !== 'decision' && node.kind !== 'terminal')) throw new Error('ACTION_GRAPH_MIGRATION_REQUIRED');
    // biome-ignore lint/correctness/useYield: forbidden legacy ports must satisfy the graph runner contract.
    const unsupported = async function* (): AsyncGenerator<MessageStreamChunk, { kind: 'finished'; reason: string }, unknown> {
      return { kind: 'finished', reason: 'unsupported_action_graph' };
    };
    const runner = new SystemOneGraphRunner(
      graph,
      {
        question: unsupported,
        group: unsupported,
        decision: (node, context, emit) => {
          const budget = {
            get calls() {
              return context.providerCalls;
            },
            set calls(value: number) {
              context.providerCalls = value;
            },
          };
          const boundedInput: RunInput = {
            ...input,
            choice: async (request, signal) => {
              if (++context.providerCalls > graph.maxProviderCalls) throw new Error('DECISION_GRAPH_PROVIDER_BUDGET');
              return input.choice(request, signal);
            },
          };
          return this.graphDecisionRun(input, boundedInput, graph, node, context.observations, context.completedEffects, budget, emit);
        },
        tool: unsupported,
        terminal: (node, context) => this.graphTerminal(input, node, context.selectedCandidate, context.observations),
      },
      input.signal,
      input.maxSteps,
      this.initialObservations(input),
      new Set(input.resume?.completedEffectFingerprints ?? []),
    );
    const result = await (yield* runner.run());
    return {
      ...result,
      providerMetadata: {
        ...result.providerMetadata,
        graphEngine: input.engineId ?? input.model,
        actionSurface: input.actionRuntime?.trace,
      },
    };
  }

  // Sends ALL of a decision's N typed questions in ONE provider call (like `graphGroup`),
  // returning the per-question answer map the deterministic assembly evaluates off. Unlike a
  // group, a choice question MAY inject dynamic candidates (authorized_tools/default_responses/
  // prior_results/prior_result_items/schema_arguments): the snapshot + `graphQuestion` build the
  // options exactly as a standalone choice node does, so the assembly can pick a tool/argument
  // from an answer. Budget is +1 for the whole decision (never +N). A transport failure PROPAGATES
  // (aborting the run, like `graphGroup`); a whole-response decode failure routes the decision's
  // `error` port. This is the runtime primitive; the runner fan-out/ports land in Phase 3.
  private async graphDecision(
    input: RunInput,
    graph: DecisionGraphV1,
    node: DecisionGraphDecisionNode,
    observations: SystemOneObservation[],
    budget: { calls: number },
    completedEffects: Set<string> = new Set(),
  ): Promise<DecisionResult> {
    if (node.questions.some((question) => question.kind !== 'choice')) throw new Error('ACTION_DECISION_CHOICE_REQUIRED');
    const snapshot = this.snapshots.build({
      tools: {},
      defaultResponses: input.defaultResponses,
      observations,
    });
    input.actionRuntime ??= await this.createActionRuntime(input);
    const discovered = await input.actionRuntime.discover();
    const surface = {
      ...discovered,
      actions: discovered.actions.filter(
        (action) =>
          !action.toolName || Object.keys(action.generatedFields).length > 0 || !completedEffects.has(JSON.stringify([action.toolName, action.fixedArgs])),
      ),
    };
    const userRequest = input.userMessages.at(-1)?.trim() ?? '';
    const calls: ConcreteCalls = new Map();
    for (const action of surface.actions) {
      const call = {
        toolName: action.toolName,
        args: action.fixedArgs,
        actionId: action.id,
        surfaceVersion: surface.version,
      };
      calls.set(action.id, call);
    }
    const questions = node.questions
      .filter((question) => !this.isArgumentQuestion(question))
      .map((question) => {
        const built = this.decisionQuestion(question, snapshot.candidates, observations);
        if (built.kind === 'choice' && question.kind === 'choice' && question.sources.includes('authorized_tools')) {
          built.options = [
            ...surface.actions.map((action) => ({
              id: action.id,
              description: action.description,
            })),
            ...built.options.filter((option) => !option.id.startsWith('tool:')),
          ].slice(0, 255);
        }
        return this.quoteRequest(built, userRequest);
      });
    if (!questions.length) return { kind: 'answers', answers: {}, calls };
    const state = this.states.compose({
      systemPrompt: input.systemPrompt,
      instructionBlocks: input.instructionBlocks,
      userMessages: input.userMessages,
      observations: [...snapshot.observations, ...surface.observations],
      actionPath: buildActionPath({ observations, trace: input.actionRuntime!.trace }),
    });
    // A decision is a SINGLE provider call: bump the budget by exactly +1 (never +N).
    if (++budget.calls > graph.maxProviderCalls) return { kind: 'finished', reason: 'provider_call_limit' };
    const ask = input.ask ?? ((request: DecisionRequest, signal?: AbortSignal) => input.choice(request as ChoiceRequest, signal));
    const request = this.questionCodec.encodeMany(state, questions, input.model);
    await input.onProviderExchange?.({ request });
    let response: unknown;
    try {
      response = await ask(request, input.signal);
    } catch (error) {
      // Transport/config failure: the request never produced a valid decision response, so it
      // aborts the run (same contract as a single question / group) instead of hiding behind `error`.
      const message = error instanceof Error ? error.message : String(error);
      await input.onProviderExchange?.({ request, error: message });
      throw error;
    }
    try {
      const answers = this.questionCodec.decodeMany(response, questions);
      await input.onProviderExchange?.({ request, response });
      return { kind: 'answers', answers, calls };
    } catch (error) {
      // A decode/shape problem on the WHOLE response routes the decision's error path.
      const message = error instanceof Error ? error.message : String(error);
      await input.onProviderExchange?.({ request, response, error: message });
      return { kind: 'error' };
    }
  }

  /**
   * Runner-facing decision handler (Phase 3). Makes the decision's SINGLE provider call
   * (via `graphDecision`, +1 budget, transport failure propagates, decode failure → `error`),
   * then evaluates the assembly and executes the gated tool plans (via `executeDecisionPlans`,
   * emitting the same tool-call/result chunks a tool node does). Returns the winning route and
   * one boolean-per-plan outcome so the runner can build the `route:<id>` and
   * `plan:<id>:success|:error` GraphSignals and route them by precedence with terminal-cut.
   */
  private async *graphDecisionRun(
    input: RunInput,
    boundedInput: RunInput,
    graph: DecisionGraphV1,
    node: DecisionGraphDecisionNode,
    observations: SystemOneObservation[],
    completedEffects: Set<string>,
    budget: { calls: number },
    emit: (part: MessageStreamChunk) => MessageStreamChunk,
  ): AsyncGenerator<
    MessageStreamChunk,
    | {
        kind: 'assembled';
        answers: DecisionAnswerMap;
        route: { id: string } | null;
        plans: Array<{ planId: string; ok: boolean }>;
      }
    | { kind: 'terminal'; answers: DecisionAnswerMap; terminal: TerminalStep }
    | { kind: 'error' }
    | { kind: 'finished'; reason: string; metadata?: Record<string, unknown> },
    unknown
  > {
    const answered = await this.graphDecision(input, graph, node, observations, budget, completedEffects);
    for (const part of this.actionTrace(input)) yield emit(part);
    if (answered.kind === 'finished')
      return {
        kind: 'finished',
        reason: answered.reason,
        metadata: answered.metadata,
      };
    if (answered.kind === 'error') return { kind: 'error' };
    const { route, plans } = yield* this.executeDecisionPlans(boundedInput, node, answered.answers, observations, completedEffects, emit, answered.calls);
    // Only executed plans (effects) fan out; a gated-out/unavailable plan produced no effect
    // and therefore no `plan:<id>` signal — it never routes.
    const planSignals = plans.flatMap((plan) => (plan.kind === 'effect' ? [{ planId: plan.planId, ok: plan.signalKind === 'tool_success' }] : []));
    if (!route && planSignals.length === 0) {
      const terminal = await this.deliverDecisionSelection(input, node, answered.answers, observations);
      if (terminal) return { kind: 'terminal', answers: answered.answers, terminal };
      const unavailable = plans.find((plan) => plan.kind === 'finished');
      if (unavailable?.kind === 'finished')
        return {
          kind: 'finished',
          reason: unavailable.reason,
          metadata: unavailable.metadata,
        };
    }
    return {
      kind: 'assembled',
      answers: answered.answers,
      route,
      plans: planSignals,
    };
  }

  /**
   * When nothing routed and no tool ran, a choice answer that picked a deliverable candidate
   * (a prior result / result item / default response, or the `blocked` option) ends the run
   * presenting it — the same terminals the default non-graph loop produces.
   */
  private async deliverDecisionSelection(
    input: RunInput,
    node: DecisionGraphDecisionNode,
    answers: DecisionAnswerMap,
    observations: SystemOneObservation[],
  ): Promise<TerminalStep | null> {
    const snapshot = this.snapshots.build({
      tools: {},
      defaultResponses: input.defaultResponses,
      observations,
    });
    for (const question of node.questions) {
      if (question.kind !== 'choice') continue;
      const answer = answers[question.id];
      if (!answer || answer.kind !== 'choice') continue;
      const selectedId = answer.selectedId;
      const deliverable = selectedId === 'blocked' || selectedId.startsWith('result:') || selectedId.startsWith('item:') || selectedId.startsWith('default:');
      if (!deliverable) continue;
      const terminal = this.terminalDecision(selectedId, snapshot.actions.get(selectedId), observations);
      if (terminal) return terminal;
    }
    return null;
  }

  /**
   * `graphQuestion` so its dynamic `sources` inject the SAME candidates a standalone choice
   * node would (tools/default responses/prior results/items/schema arguments); noul/score map
   * their fixed fields. The choice/noul/score decision-question shapes are field-compatible with
   * `graphQuestion`'s node parameter, so the exact option-building logic is shared, not copied.
   */
  private decisionQuestion(question: DecisionGraphQuestion, candidates: ChoiceCandidate[], observations: SystemOneObservation[]): DecisionQuestion {
    if (question.kind !== 'choice') throw new Error('ACTION_DECISION_CHOICE_REQUIRED');
    return this.graphQuestion(question as Extract<DecisionGraphNode, { kind: 'choice' }>, candidates, observations);
  }

  /** A decision question states the request it is about, which choice models weigh far more than the state. */
  private quoteRequest(question: DecisionQuestion, request: string): DecisionQuestion {
    if (!request) return question;
    return {
      ...question,
      prompt: `The user asked: "${request.slice(0, 500)}". ${question.prompt}`.slice(0, 2_000),
    };
  }

  /** A separate `schema_arguments` question (no tool catalog of its own) is folded into the action question and never sent. */
  private isArgumentQuestion(question: DecisionGraphQuestion): boolean {
    return question.kind === 'choice' && question.sources.includes('schema_arguments') && !question.sources.includes('authorized_tools');
  }

  private async *executeDecisionPlans(
    input: RunInput,
    node: DecisionGraphDecisionNode,
    answers: DecisionAnswerMap,
    observations: SystemOneObservation[],
    completedEffects: Set<string>,
    emit: (part: MessageStreamChunk) => MessageStreamChunk,
    calls: ConcreteCalls = new Map(),
  ): AsyncGenerator<MessageStreamChunk, { route: { id: string } | null; plans: DecisionPlanOutcome[] }, unknown> {
    const evaluation = evaluateAssembly(node.assembly, answers);
    const plans: DecisionPlanOutcome[] = [];
    for (const plan of evaluation.toolPlans) {
      const outcome = yield* this.executeDecisionPlan(input, plan, answers, observations, completedEffects, emit, calls);
      plans.push(outcome);
    }
    return { route: evaluation.route, plans };
  }

  private async *executeDecisionPlan(
    input: RunInput,
    plan: DecisionGraphToolPlan,
    answers: DecisionAnswerMap,
    observations: SystemOneObservation[],
    completedEffects: Set<string>,
    emit: (part: MessageStreamChunk) => MessageStreamChunk,
    calls: ConcreteCalls,
  ): AsyncGenerator<MessageStreamChunk, DecisionPlanOutcome, unknown> {
    const call = this.chosenCall(plan, answers, calls);
    if (call?.actionId) {
      const runtime = input.actionRuntime!;
      const toolCallId = randomUUID();
      let fields: Record<string, unknown> = {};
      try {
        fields = await runtime.generateSelectedFields(call.actionId, call.surfaceVersion);
        call.args = (await runtime.validate(call.actionId, fields, call.surfaceVersion)).args;
      } catch (error) {
        for (const part of this.actionTrace(input)) yield emit(part);
        const message = error instanceof Error ? error.message : 'ACTION_GENERATION_FAILED';
        if (call.toolName) {
          observations.push({ toolCallId, toolName: call.toolName, ok: false, error: message });
          yield emit({ type: 'tool-error', toolCallId, toolName: call.toolName, error: message });
        }
        return { kind: 'effect', planId: plan.id, signalKind: 'tool_error' };
      }
      for (const part of this.actionTrace(input)) yield emit(part);
      if (call.toolName)
        yield emit({
          type: 'tool-call',
          toolCallId,
          toolName: call.toolName,
          input: call.args,
        });
      this.toolCallIds.set(runtime, toolCallId);
      const result = await runtime.execute(call.actionId, fields, call.surfaceVersion);
      for (const part of this.actionTrace(input)) yield emit(part);
      if (!call.toolName)
        return {
          kind: 'effect',
          planId: plan.id,
          signalKind: result.success ? 'tool_success' : 'tool_error',
        };
      observations.push(
        result.success
          ? {
              toolCallId,
              toolName: call.toolName,
              ok: true,
              result: result.result,
              actionId: call.actionId,
            }
          : {
              toolCallId,
              toolName: call.toolName,
              ok: false,
              error: result.error,
              actionId: call.actionId,
            },
      );
      yield emit(
        result.success
          ? {
              type: 'tool-result',
              toolCallId,
              toolName: call.toolName,
              output: result.result,
            }
          : {
              type: 'tool-error',
              toolCallId,
              toolName: call.toolName,
              error: result.error ?? 'Action failed',
            },
      );
      if (result.uncertain)
        return {
          kind: 'finished',
          planId: plan.id,
          reason: 'execution_uncertain',
        };
      if (result.success) {
        if (result.action.policy.risk !== 'low' || Object.keys(result.action.generatedFields).length) completedEffects.clear();
        else completedEffects.add(JSON.stringify([call.toolName, call.args]));
      }
      return {
        kind: 'effect',
        planId: plan.id,
        signalKind: result.success ? 'tool_success' : 'tool_error',
      };
    }
    return {
      kind: 'finished',
      planId: plan.id,
      reason: 'unavailable_reference',
      metadata: { code: 'ACTION_SELECTION_REQUIRED' },
    };
  }

  /** The concrete call (`call:<n>`) the plan's question selected, if any. */
  private chosenCall(plan: DecisionGraphToolPlan, answers: DecisionAnswerMap, calls: ConcreteCalls) {
    if (plan.toolRef.kind !== 'fromQuestion') return undefined;
    const answer = answers[plan.toolRef.questionId];
    return answer?.kind === 'choice' ? calls.get(answer.selectedId) : undefined;
  }

  private async graphTerminal(
    input: RunInput,
    node: Extract<DecisionGraphNode, { kind: 'terminal' }>,
    selectedCandidate: string,
    observations: SystemOneObservation[],
  ): Promise<TerminalStep> {
    let selected: TerminalStep | null = null;
    if (node.selectedCandidate) {
      const snapshot = this.snapshots.build({
        tools: {},
        defaultResponses: input.defaultResponses,
        observations,
      });
      // A `prior_result` terminal reached without a selected result (e.g. right after a decision's
      // tool plan) delivers the latest successful result.
      const latest = observations.findLast((observation) => observation.ok);
      const candidate =
        node.selectedCandidate === 'prior_result' && !selectedCandidate.startsWith('result:') && latest ? `result:${latest.toolCallId}` : selectedCandidate;
      selected = this.terminalDecision(candidate, snapshot.actions.get(candidate), observations);
    }
    if (selected) return selected;
    const text = node.reason ?? '';
    const reason = node.result === 'blocked' ? 'blocked' : 'stop';
    return {
      text,
      reason,
      metadata: { source: 'graph_terminal', nodeId: node.id },
      parts: [
        { type: 'text-delta', text },
        { type: 'finish', finishReason: reason },
      ],
    };
  }

  private graphQuestion(
    node: Extract<DecisionGraphNode, { kind: 'choice' }>,
    candidates: ChoiceCandidate[],
    observations: SystemOneObservation[],
  ): DecisionQuestion {
    const resultCandidates = this.resultCandidates(observations);
    const options = [...node.options];
    // When this node can also present prior results (`prior_results`), a tool
    // that already produced a successful observation must NOT be re-offered as
    // an executable `tool:` candidate: its `result:` candidate already means
    // "deliver this result to the user". Re-offering it lets the model keep
    // re-selecting the same tool (e.g. git_status → git_status), which the
    // repeated-effect guard then aborts as a dead end — showing a wasted,
    // duplicated decision in the Activity instead of the answer. Suppressing
    // satisfied tools forces progress: pick a different tool, or present the
    // result. Nodes without `prior_results` keep every tool available.
    const canPresentResults = node.sources.includes('prior_results') && resultCandidates.length > 0;
    const satisfiedToolCandidateIds = canPresentResults
      ? new Set(observations.filter((observation) => observation.ok).map((observation) => `tool:${observation.toolName}`))
      : new Set<string>();
    if (node.sources.includes('authorized_tools'))
      options.push(...candidates.filter((candidate) => candidate.id.startsWith('tool:') && !satisfiedToolCandidateIds.has(candidate.id)));
    if (node.sources.includes('default_responses')) options.push(...candidates.filter((candidate) => candidate.id.startsWith('default:')));
    if (node.sources.includes('prior_results')) options.push(...resultCandidates);
    // Explode the last successful array result into one candidate per element. Bounded by the
    // codec's 255-candidate ceiling minus the options already accumulated, so the encode never
    // overflows even when combined with other dynamic catalogs.
    if (node.sources.includes('prior_result_items')) options.push(...this.resultItemCandidates(observations, options.length));
    return { kind: 'choice', id: node.id, prompt: node.prompt, options };
  }

  private terminalDecision(
    decisionId: string,
    action: { type: string; text?: string; responseId?: string } | undefined,
    observations: SystemOneObservation[],
  ): {
    text: string;
    reason: string;
    metadata: Record<string, unknown>;
    parts: MessageStreamChunk[];
  } | null {
    if (decisionId === 'blocked') {
      const text = 'Não foi possível atender ao pedido com as Tools disponíveis.';
      return {
        text,
        reason: 'blocked',
        metadata: { source: 'blocked' },
        parts: [
          { type: 'text-delta', text },
          { type: 'finish', finishReason: 'blocked' },
        ],
      };
    }
    if (action?.type === 'default') {
      const text = action.text ?? '';
      return {
        text,
        reason: 'stop',
        metadata: {
          source: 'agent_default_response',
          responseId: action.responseId,
        },
        parts: [
          { type: 'text-delta', text },
          { type: 'finish', finishReason: 'stop' },
        ],
      };
    }
    if (decisionId.startsWith('item:')) return this.itemTerminal(decisionId, observations);
    if (!decisionId.startsWith('result:')) return null;
    const result = observations.find((observation) => observation.toolCallId === decisionId.slice(7) && observation.ok);
    if (!result) throw new Error('SYSTEM_ONE_RESULT_NOT_FOUND');
    const text = this.renderResult(result.result);
    return {
      text,
      reason: 'stop',
      metadata: { source: 'tool_result', toolCallId: result.toolCallId },
      parts: [
        { type: 'text-delta', text },
        { type: 'finish', finishReason: 'stop' },
      ],
    };
  }

  /**
   * Delivers a SINGLE element of a prior successful array result to the user. `decisionId` is
   * `item:<toolCallId>:<index>`; a missing observation or an out-of-range/non-array element is a
   * genuine unavailable reference and throws, matching the `result:` path.
   */
  private itemTerminal(
    decisionId: string,
    observations: SystemOneObservation[],
  ): {
    text: string;
    reason: string;
    metadata: Record<string, unknown>;
    parts: MessageStreamChunk[];
  } {
    const separator = decisionId.lastIndexOf(':');
    const toolCallId = decisionId.slice(5, separator);
    const index = Number(decisionId.slice(separator + 1));
    const observation = observations.find((item) => item.toolCallId === toolCallId && item.ok);
    if (!observation || !Array.isArray(observation.result) || !Number.isInteger(index) || index < 0 || index >= observation.result.length) {
      throw new Error('SYSTEM_ONE_RESULT_ITEM_NOT_FOUND');
    }
    const text = this.renderResult(observation.result[index]);
    return {
      text,
      reason: 'stop',
      metadata: {
        source: 'tool_result_item',
        toolCallId: observation.toolCallId,
        index,
      },
      parts: [
        { type: 'text-delta', text },
        { type: 'finish', finishReason: 'stop' },
      ],
    };
  }

  private schemaOf(schema: unknown): unknown {
    if (schema && typeof schema === 'object' && 'jsonSchema' in schema) return (schema as { jsonSchema: unknown }).jsonSchema;
    return schema;
  }

  /**
   * Projects successful observations into routable `prior_results` choice candidates. Real Tool
   * results are offered so the model can route a prior Tool result back to the user.
   */
  private resultCandidates(observations: SystemOneObservation[]): ChoiceCandidate[] {
    return observations
      .filter((observation) => observation.ok && !isUnproductiveResult(observation.result))
      .slice(-16)
      .map((observation) => {
        // A content preview lets the model tell which result actually answers the request.
        const preview = this.itemPreview(observation.result).replace(/\s+/g, ' ').slice(0, 160);
        return {
          id: `result:${observation.toolCallId}`,
          description: `Return the result of ${observation.toolName} to the user: ${preview}`,
        };
      });
  }

  /**
   * Explodes the LAST successful observation whose result is an array into one routable candidate
   * per element (`item:<toolCallId>:<index>`), so the model can pick a SINGLE element of a list a
   * prior Tool produced. Non-array (or no successful) results yield no candidates. The number of
   * candidates is bounded by the codec's 255-candidate ceiling minus the candidates already
   * present, and each element's description is a JSON preview capped at 1000 chars.
   */
  private resultItemCandidates(observations: SystemOneObservation[], alreadyPresent = 0): ChoiceCandidate[] {
    const observation = observations.filter((item) => item.ok).findLast((item) => Array.isArray(item.result));
    if (!observation || !Array.isArray(observation.result)) return [];
    const budget = Math.max(0, 255 - alreadyPresent);
    return observation.result.slice(0, budget).map((element, index) => ({
      id: `item:${observation.toolCallId}:${index}`,
      description: this.itemPreview(element),
    }));
  }

  /** A short, single-value preview of one list element: strings verbatim, everything else via JSON, capped at 1000 chars. */
  private itemPreview(element: unknown): string {
    const raw = typeof element === 'string' ? element : this.stringifyElement(element);
    const trimmed = raw.trim().length > 0 ? raw : String(element);
    return trimmed.length > 1_000 ? trimmed.slice(0, 1_000) : trimmed;
  }

  private stringifyElement(element: unknown): string {
    try {
      const pretty = JSON.stringify(element);
      return pretty === undefined ? String(element) : pretty;
    } catch {
      return String(element);
    }
  }

  private renderResult(result: unknown): string {
    return presentSystemOneResult(result);
  }
}
