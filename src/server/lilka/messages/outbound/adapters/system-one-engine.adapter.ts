import { randomUUID } from 'node:crypto';
import type { ToolLifecycleEvent } from '@/server/lilka/tools/application/services/tool-hook-lifecycle.service';
import type { AgentDefaultResponse } from '@/server/shared/types/agent-default-response';
import type {
  DecisionAnswer,
  DecisionGraphArgSource,
  DecisionGraphDecisionNode,
  DecisionGraphNode,
  DecisionGraphQuestion,
  DecisionGraphToolPlan,
  DecisionGraphV1,
} from '@/server/shared/types/decision-graph';
import type { AssistantGenerationResult, DomainToolSet, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import { type DecisionAnswerMap, evaluateAssembly } from '../../domain/services/decision-assembly';
import { presentSystemOneResult } from '../../domain/services/system-one-result-presentation';
import type { SystemOneObservation, SystemOnePendingInput, SystemOneResumeState } from '../../domain/types/system-one-resume.types';
import { SystemOneGraphRunner } from './system-one-graph-runner';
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
type SelectedStep =
  | { kind: 'terminal'; terminal: TerminalStep }
  | { kind: 'input'; checkpoint: SystemOnePendingInput }
  | {
      kind: 'tool';
      toolName: string;
      schema: unknown;
      args: Record<string, unknown>;
      toolCallId: string;
    };
type StepOutcome = { kind: 'terminal'; terminal: TerminalStep } | { kind: 'finished'; reason: string } | { kind: 'continue' };
type Choice = (request: ChoiceRequest, signal?: AbortSignal) => Promise<unknown>;
type GraphAnswerResult =
  | {
      kind: 'answer';
      answer: DecisionAnswer | { kind: 'error' };
      args?: Record<string, unknown>;
      error?: string;
    }
  | { kind: 'finished'; reason: string; metadata?: Record<string, unknown> };

// The outcome of a decision's SINGLE provider call: either the per-question answer map
// (assembly is evaluated deterministically off this), a whole-response decode failure
// routed to the decision's `error` port, or a run-ending budget/support finish. A
// transport failure PROPAGATES (aborts the run) exactly like `graphGroup`.
type DecisionResult =
  | { kind: 'answers'; answers: DecisionAnswerMap }
  | { kind: 'error' }
  | { kind: 'finished'; reason: string; metadata?: Record<string, unknown> };
// One tool plan's execution outcome, surfaced as the `plan:<id>:success|:error` port by
// the runner (Phase 3). `success`/`error` mirror the tool node's success/error effect; a
// gate/resolution failure that never ran the tool is a `finished` unavailable reference.
type DecisionPlanOutcome =
  | { kind: 'effect'; planId: string; signalKind: 'tool_success' | 'tool_error' }
  | { kind: 'finished'; planId: string; reason: string; metadata?: Record<string, unknown> };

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
  workspaceRoot?: string;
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

  async *run(input: RunInput): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    if (input.graph) return yield* this.runConfigured(input, input.graph);
    const observations: SystemOneObservation[] = this.initialObservations(input);
    const parts: MessageStreamChunk[] = [];
    const completedEffects = new Set(input.resume?.completedEffectFingerprints ?? []);
    let pending = input.resume;
    const emit = (part: MessageStreamChunk) => {
      parts.push(part);
      return part;
    };
    const finish = (text: string, reason: string, terminal?: Record<string, unknown>): AssistantGenerationResult => ({
      text,
      streamParts: parts,
      finishReason: reason,
      providerMetadata: {
        engine: 'system-one',
        observations,
        completedEffectFingerprints: [...completedEffects],
        ...(terminal ? { terminal } : {}),
      },
    });

    for (let step = 0; step < (input.maxSteps ?? 12); step += 1) {
      if (input.signal?.aborted) return finish('', 'cancelled');
      const toolSet = await input.resolveTools();
      const result = yield* this.executeStep(input, toolSet, observations, completedEffects, pending, emit);
      pending = undefined;
      if (result.kind === 'terminal') return finish(result.terminal.text, result.terminal.reason, result.terminal.metadata);
      if (result.kind === 'finished') return finish('', result.reason);
    }
    return finish('', 'step_limit');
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
    const resumeNodeId = input.resume ? this.resumeGraphNode(graph, input.resume) : undefined;
    const runner = new SystemOneGraphRunner(
      graph,
      {
        question: (node, context) => {
          const boundedInput: RunInput = {
            ...input,
            choice: async (request, signal) => {
              if (++context.providerCalls > graph.maxProviderCalls) throw new Error('DECISION_GRAPH_PROVIDER_BUDGET');
              return input.choice(request, signal);
            },
          };
          const budget = {
            get calls() {
              return context.providerCalls;
            },
            set calls(value: number) {
              context.providerCalls = value;
            },
          };
          return this.graphAnswer(input, boundedInput, graph, node, context.selectedCandidate, context.observations, budget);
        },
        group: (node, context) => {
          const budget = {
            get calls() {
              return context.providerCalls;
            },
            set calls(value: number) {
              context.providerCalls = value;
            },
          };
          return this.graphGroup(input, graph, node, context.observations, budget);
        },
        decision: (node, context, emit) => {
          const budget = {
            get calls() {
              return context.providerCalls;
            },
            set calls(value: number) {
              context.providerCalls = value;
            },
          };
          return this.graphDecisionRun(input, graph, node, context.observations, context.completedEffects, budget, emit);
        },
        tool: (node, context, emit) =>
          this.graphTool(
            input,
            node,
            context.selectedCandidate,
            context.selectedArgs,
            context.observations,
            context.completedEffects,
            emit,
            node.id === resumeNodeId ? input.resume : undefined,
          ),
        terminal: (node, context) => this.graphTerminal(input, node, context.selectedCandidate, context.observations),
      },
      input.signal,
      input.maxSteps,
      this.initialObservations(input),
      new Set(input.resume?.completedEffectFingerprints ?? []),
      resumeNodeId && input.resume
        ? {
            nodeId: resumeNodeId,
            candidate: `tool:${input.resume.toolName}`,
            args: input.resume.values,
          }
        : undefined,
    );
    const result = await (yield* runner.run());
    return {
      ...result,
      providerMetadata: {
        ...result.providerMetadata,
        graphEngine: input.engineId ?? input.model,
      },
    };
  }

  private resumeGraphNode(graph: DecisionGraphV1, resume: SystemOneResumeState): string {
    const matches = graph.nodes.filter((node) => node.kind === 'tool' && (node.selectedCandidate || node.toolId === resume.toolName));
    const selected = resume.graphNodeId ? matches.find((node) => node.id === resume.graphNodeId) : matches.length === 1 ? matches[0] : undefined;
    if (!selected) throw new Error('SYSTEM_ONE_RESUME_TOOL_ROUTE_UNAVAILABLE');
    return selected.id;
  }

  // The question handler conforms to GraphRunnerPort.question's AsyncGenerator contract but no
  // longer emits stream parts — autonomous argument resolution never yields a `closed-input-request`.
  // biome-ignore lint/correctness/useYield: must satisfy the AsyncGenerator port contract
  private async *graphAnswer(
    input: RunInput,
    boundedInput: RunInput,
    graph: DecisionGraphV1,
    node: Extract<DecisionGraphNode, { kind: 'choice' | 'noul' | 'score' }>,
    selectedCandidate: string,
    observations: SystemOneObservation[],
    budget: { calls: number },
  ): AsyncGenerator<MessageStreamChunk, GraphAnswerResult, unknown> {
    if (node.kind === 'choice' && node.sources.includes('schema_arguments')) {
      return await this.graphArguments(input, boundedInput, selectedCandidate, observations);
    }
    return await this.graphProviderAnswer(input, graph, node, observations, budget);
  }

  private async graphArguments(
    input: RunInput,
    boundedInput: RunInput,
    selectedCandidate: string,
    observations: SystemOneObservation[],
  ): Promise<GraphAnswerResult> {
    const toolName = selectedCandidate.slice(5);
    const tool = (await input.resolveTools())[toolName];
    if (!selectedCandidate.startsWith('tool:') || !tool)
      return {
        kind: 'finished',
        reason: 'unavailable_reference',
        metadata: { code: 'SYSTEM_ONE_ACTION_NOT_AVAILABLE', toolName },
      };
    const schema = await this.schemaOf(tool.inputSchema);
    const args = await this.chooseArguments(boundedInput, toolName, schema, observations);
    if (args !== null)
      return {
        kind: 'answer',
        answer: { kind: 'choice', selectedId: 'value:0' },
        args,
      };
    // The free-form (`schema_arguments`) argument path is never a human checkpoint: only a node
    // whose `argumentSource === 'user_input'` may prompt the user (handled in graphToolSelection).
    // A required arg that cannot be resolved autonomously here is an autonomous failure, so route
    // the graph error path via `unavailable_reference` instead of emitting `closed-input-request`.
    return {
      kind: 'finished',
      reason: 'unavailable_reference',
      metadata: { code: 'SYSTEM_ONE_ARGUMENT_UNAVAILABLE', toolName },
    };
  }

  private async graphProviderAnswer(
    input: RunInput,
    graph: DecisionGraphV1,
    node: Extract<DecisionGraphNode, { kind: 'choice' | 'noul' | 'score' }>,
    observations: SystemOneObservation[],
    budget: { calls: number },
  ): Promise<GraphAnswerResult> {
    const snapshot = this.snapshots.build({
      tools: await input.resolveTools(),
      defaultResponses: input.defaultResponses,
      observations,
    });
    const question = this.graphQuestion(node, snapshot.candidates, observations);
    const state = this.states.compose({
      systemPrompt: input.systemPrompt,
      instructionBlocks: input.instructionBlocks,
      userMessages: input.userMessages,
      observations: snapshot.observations,
    });
    if (++budget.calls > graph.maxProviderCalls) return { kind: 'finished', reason: 'provider_call_limit' };
    const ask =
      input.ask ??
      (question.kind === 'choice' ? (request: DecisionRequest, signal?: AbortSignal) => input.choice(request as ChoiceRequest, signal) : undefined);
    if (!ask)
      return {
        kind: 'finished',
        reason: 'unsupported_question',
        metadata: { kind: question.kind },
      };
    const request = this.questionCodec.encode(state, question, input.model);
    await input.onProviderExchange?.({ request });
    let response: unknown;
    try {
      response = await ask(request, input.signal);
    } catch (error) {
      // A transport/config failure means the request never produced a valid decision
      // response (fetch rejection / ECONNREFUSED, non-OK HTTP, or a missing API key).
      // Surfacing it as an `answer: { kind: 'error' }` would route the graph's `error`
      // port to a terminal and hide the real failure behind an empty completion, so it
      // must abort the run: propagate it to the use-case, which renders a real error.
      const message = error instanceof Error ? error.message : String(error);
      await input.onProviderExchange?.({ request, error: message });
      throw error;
    }
    try {
      const answer = this.questionCodec.decode(response, question);
      await input.onProviderExchange?.({ request, response });
      return { kind: 'answer', answer };
    } catch (error) {
      // A decode/answer-shape problem on a real (received) response is a genuine model
      // decision-error: keep routing it through the graph's `error` port.
      const message = error instanceof Error ? error.message : String(error);
      await input.onProviderExchange?.({ request, response, error: message });
      return {
        kind: 'answer',
        answer: { kind: 'error' },
        error: 'SYSTEM_ONE_PROVIDER_ERROR',
      };
    }
  }

  // Sends ALL of a group's members in ONE provider call. Encodes them with `encodeMany`
  // (map keyed by member id), asks once, decodes with `decodeMany` (a member absent from
  // the response decodes to abstain for that member). The provider budget is incremented by
  // exactly +1 for the whole group. A transport failure propagates (aborting the run, same
  // as a single question); a decode failure of the WHOLE response routes group-level `error`.
  private async *graphGroup(
    input: RunInput,
    graph: DecisionGraphV1,
    node: Extract<DecisionGraphNode, { kind: 'group' }>,
    observations: SystemOneObservation[],
    budget: { calls: number },
  ): AsyncGenerator<
    MessageStreamChunk,
    | {
        kind: 'answers';
        answers: Record<string, DecisionAnswer | { kind: 'error' }>;
      }
    | { kind: 'error' }
    | { kind: 'finished'; reason: string; metadata?: Record<string, unknown> },
    unknown
  > {
    const snapshot = this.snapshots.build({
      tools: await input.resolveTools(),
      defaultResponses: input.defaultResponses,
      observations,
    });
    const questions = node.members.map((member) => this.groupMemberQuestion(member));
    const state = this.states.compose({
      systemPrompt: input.systemPrompt,
      instructionBlocks: input.instructionBlocks,
      userMessages: input.userMessages,
      observations: snapshot.observations,
    });
    // A group is a SINGLE provider call: bump the budget by exactly +1 (never +N).
    if (++budget.calls > graph.maxProviderCalls) return { kind: 'finished', reason: 'provider_call_limit' };
    const ask = input.ask ?? ((request: DecisionRequest, signal?: AbortSignal) => input.choice(request as ChoiceRequest, signal));
    const request = this.questionCodec.encodeMany(state, questions, input.model);
    await input.onProviderExchange?.({ request });
    let response: unknown;
    try {
      response = await ask(request, input.signal);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await input.onProviderExchange?.({ request, error: message });
      throw error;
    }
    try {
      const decoded = this.questionCodec.decodeMany(response, questions);
      await input.onProviderExchange?.({ request, response });
      return { kind: 'answers', answers: decoded };
    } catch (error) {
      // A decode/shape problem on the whole response routes the group's error path.
      const message = error instanceof Error ? error.message : String(error);
      await input.onProviderExchange?.({ request, response, error: message });
      return { kind: 'error' };
    }
  }

  /** Maps a group member to the codec's DecisionQuestion (fixed options only; no dynamic catalogs). */
  private groupMemberQuestion(member: import('@/server/shared/types/decision-graph').DecisionGraphGroupMember): DecisionQuestion {
    if (member.kind === 'noul') return { kind: 'noul', id: member.id, prompt: member.prompt };
    if (member.kind === 'score')
      return {
        kind: 'score',
        id: member.id,
        prompt: member.prompt,
        legend: member.legend,
      };
    return {
      kind: 'choice',
      id: member.id,
      prompt: member.prompt,
      options: member.options,
    };
  }

  /**
   * Phase 2 isolated runtime surface for the Decision Card. Executes a decision's SINGLE
   * provider call and returns the per-question answer map (assembly is evaluated off it). This
   * public entry point lets the runtime pieces (single call, budget, decode-error → error,
   * provider_call_limit) be exercised WITHOUT the runner fan-out/ports, which land in Phase 3.
   */
  async decisionAnswers(
    input: RunInput,
    graph: DecisionGraphV1,
    node: DecisionGraphDecisionNode,
    observations: SystemOneObservation[],
  ): Promise<DecisionResult> {
    const budget = { calls: 0 };
    return this.graphDecision(input, graph, node, observations, budget);
  }

  /**
   * Phase 2 isolated runtime surface: evaluates a decision's assembly against an answer map and
   * executes the gated tool plans in declared order, yielding the same stream parts a tool node
   * does. Returns the winning route id (route fan-out is Phase 3) and one outcome per plan.
   */
  async *decisionPlans(
    input: RunInput,
    node: DecisionGraphDecisionNode,
    answers: DecisionAnswerMap,
    observations: SystemOneObservation[] = [],
    completedEffects: Set<string> = new Set(),
  ): AsyncGenerator<MessageStreamChunk, { route: { id: string } | null; plans: DecisionPlanOutcome[] }, unknown> {
    const parts: MessageStreamChunk[] = [];
    const emit = (part: MessageStreamChunk) => {
      parts.push(part);
      return part;
    };
    return yield* this.executeDecisionPlans(input, node, answers, observations, completedEffects, emit);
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
  ): Promise<DecisionResult> {
    const snapshot = this.snapshots.build({
      tools: await input.resolveTools(),
      defaultResponses: input.defaultResponses,
      observations,
    });
    const questions = node.questions.map((question) => this.decisionQuestion(question, snapshot.candidates, observations));
    const state = this.states.compose({
      systemPrompt: input.systemPrompt,
      instructionBlocks: input.instructionBlocks,
      userMessages: input.userMessages,
      observations: snapshot.observations,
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
      return { kind: 'answers', answers };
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
    graph: DecisionGraphV1,
    node: DecisionGraphDecisionNode,
    observations: SystemOneObservation[],
    completedEffects: Set<string>,
    budget: { calls: number },
    emit: (part: MessageStreamChunk) => MessageStreamChunk,
  ): AsyncGenerator<
    MessageStreamChunk,
    | { kind: 'assembled'; answers: DecisionAnswerMap; route: { id: string } | null; plans: Array<{ planId: string; ok: boolean }> }
    | { kind: 'error' }
    | { kind: 'finished'; reason: string; metadata?: Record<string, unknown> },
    unknown
  > {
    const answered = await this.graphDecision(input, graph, node, observations, budget);
    if (answered.kind === 'finished') return { kind: 'finished', reason: answered.reason, metadata: answered.metadata };
    if (answered.kind === 'error') return { kind: 'error' };
    const { route, plans } = yield* this.executeDecisionPlans(input, node, answered.answers, observations, completedEffects, emit);
    // Only executed plans (effects) fan out; a gated-out/unavailable plan produced no effect
    // and therefore no `plan:<id>` signal — it never routes.
    const planSignals = plans.flatMap((plan) => (plan.kind === 'effect' ? [{ planId: plan.planId, ok: plan.signalKind === 'tool_success' }] : []));
    return { kind: 'assembled', answers: answered.answers, route, plans: planSignals };
  }

  /**
   * `graphQuestion` so its dynamic `sources` inject the SAME candidates a standalone choice
   * node would (tools/default responses/prior results/items/schema arguments); noul/score map
   * their fixed fields. The choice/noul/score decision-question shapes are field-compatible with
   * `graphQuestion`'s node parameter, so the exact option-building logic is shared, not copied.
   */
  private decisionQuestion(question: DecisionGraphQuestion, candidates: ChoiceCandidate[], observations: SystemOneObservation[]): DecisionQuestion {
    if (question.kind === 'noul') return { kind: 'noul', id: question.id, prompt: question.prompt };
    if (question.kind === 'score') return { kind: 'score', id: question.id, prompt: question.prompt, legend: question.legend };
    return this.graphQuestion(question as Extract<DecisionGraphNode, { kind: 'choice' }>, candidates, observations);
  }

  /**
   * Evaluates a decision's assembly against the answers and executes the gated tool plans in
   * DECLARED order, reusing the exact `graphTool` machinery (schema resolution, fingerprint/
   * idempotency, lifecycle, tool-call/result/error chunks). Each plan resolves its tool from the
   * `toolRef` (fixed id, or the `tool:<name>` a choice question selected) and each argument from
   * its `ArgSource` (fixed / fromQuestionChoice / fromQuestionScore / fromPriorResult /
   * fromUserInput). It yields the same stream parts as a tool node and returns one outcome per
   * executed plan (the `plan:<id>:success|:error` signal the runner routes in Phase 3), plus the
   * winning route id from the assembly (route fan-out is wired in Phase 3).
   */
  private async *executeDecisionPlans(
    input: RunInput,
    node: DecisionGraphDecisionNode,
    answers: DecisionAnswerMap,
    observations: SystemOneObservation[],
    completedEffects: Set<string>,
    emit: (part: MessageStreamChunk) => MessageStreamChunk,
  ): AsyncGenerator<MessageStreamChunk, { route: { id: string } | null; plans: DecisionPlanOutcome[] }, unknown> {
    const evaluation = evaluateAssembly(node.assembly, answers);
    const plans: DecisionPlanOutcome[] = [];
    for (const plan of evaluation.toolPlans) {
      const outcome = yield* this.executeDecisionPlan(input, plan, answers, observations, completedEffects, emit);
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
  ): AsyncGenerator<MessageStreamChunk, DecisionPlanOutcome, unknown> {
    const toolName = this.resolveToolRef(plan, answers);
    if (!toolName) return { kind: 'finished', planId: plan.id, reason: 'unavailable_reference', metadata: { code: 'SYSTEM_ONE_ACTION_NOT_AVAILABLE' } };
    const toolSet = await input.resolveTools();
    if (!toolSet[toolName])
      return { kind: 'finished', planId: plan.id, reason: 'unavailable_reference', metadata: { code: 'SYSTEM_ONE_ACTION_NOT_AVAILABLE', toolName } };
    const schema = await this.schemaOf(toolSet[toolName].inputSchema);
    // `fromUserInput` is the ONLY human checkpoint (like a `user_input` tool node); every other
    // source resolves deterministically off the answers/observations, so a required arg that
    // cannot be resolved is an autonomous failure routed as `unavailable_reference`.
    if (this.planNeedsUserInput(plan)) {
      const selection = this.graphInputCheckpoint(plan.id, toolName, schema, observations, completedEffects);
      const outcome = yield* this.executeSelected(input, toolSet, observations, completedEffects, selection, emit);
      if (outcome.kind === 'finished') return { kind: 'finished', planId: plan.id, reason: outcome.reason };
      return { kind: 'effect', planId: plan.id, signalKind: observations.at(-1)?.ok ? 'tool_success' : 'tool_error' };
    }
    const args = this.resolvePlanArguments(plan, answers, observations);
    if (!args) return { kind: 'finished', planId: plan.id, reason: 'unavailable_reference', metadata: { code: 'SYSTEM_ONE_ARGUMENT_UNAVAILABLE', toolName } };
    const selection = { kind: 'tool' as const, toolName, schema, args, toolCallId: randomUUID() };
    const outcome = yield* this.executeSelected(input, toolSet, observations, completedEffects, selection, emit);
    if (outcome.kind === 'finished') return { kind: 'finished', planId: plan.id, reason: outcome.reason };
    return { kind: 'effect', planId: plan.id, signalKind: observations.at(-1)?.ok ? 'tool_success' : 'tool_error' };
  }

  /** A fixed tool id, or the `tool:<name>` a choice question selected (`fromQuestion`). */
  private resolveToolRef(plan: DecisionGraphToolPlan, answers: DecisionAnswerMap): string | null {
    if (plan.toolRef.kind === 'fixed') return plan.toolRef.toolId;
    const answer = answers[plan.toolRef.questionId];
    if (!answer || answer.kind !== 'choice' || !answer.selectedId.startsWith('tool:')) return null;
    return answer.selectedId.slice(5);
  }

  /** A plan needs a human checkpoint iff any argument is sourced `fromUserInput`. */
  private planNeedsUserInput(plan: DecisionGraphToolPlan): boolean {
    return Object.values(plan.arguments).some((source) => source.kind === 'fromUserInput');
  }

  /**
   * Resolves every argument of a tool plan from its typed source. Returns null (an autonomous
   * unavailable reference) if any source cannot resolve: a missing/wrong-kind question answer, a
   * choice with no selection, or an absent prior result. `fromUserInput` is handled upstream.
   */
  private resolvePlanArguments(plan: DecisionGraphToolPlan, answers: DecisionAnswerMap, observations: SystemOneObservation[]): Record<string, unknown> | null {
    const args: Record<string, unknown> = {};
    for (const [name, source] of Object.entries(plan.arguments)) {
      const value = this.resolveArgSource(source, answers, observations);
      if (value === undefined) return null;
      args[name] = value;
    }
    return args;
  }

  private resolveArgSource(source: DecisionGraphArgSource, answers: DecisionAnswerMap, observations: SystemOneObservation[]): unknown {
    if (source.kind === 'fixed') return source.value ?? null;
    if (source.kind === 'fromQuestionChoice') {
      const answer = answers[source.questionId];
      return answer && answer.kind === 'choice' ? answer.selectedId : undefined;
    }
    if (source.kind === 'fromQuestionScore') {
      const answer = answers[source.questionId];
      return answer && answer.kind === 'score' ? answer.expected : undefined;
    }
    if (source.kind === 'fromPriorResult') {
      // Reuse the tool node's prior-result semantics: the latest successful OBJECT result.
      const resolved = this.priorResultArguments(observations, '');
      return resolved ?? undefined;
    }
    // `fromUserInput` never reaches here (handled by `planNeedsUserInput` upstream).
    return undefined;
  }

  private async *graphTool(
    input: RunInput,
    node: Extract<DecisionGraphNode, { kind: 'tool' }>,
    selectedCandidate: string,
    selectedArgs: Record<string, unknown>,
    observations: SystemOneObservation[],
    completedEffects: Set<string>,
    emit: (part: MessageStreamChunk) => MessageStreamChunk,
    resume?: SystemOneResumeState,
  ): AsyncGenerator<
    MessageStreamChunk,
    { kind: 'finished'; reason: string; metadata?: Record<string, unknown> } | { kind: 'effect'; signalKind: 'tool_success' | 'tool_error' },
    unknown
  > {
    const prepared = await this.prepareGraphTool(input, node, selectedCandidate, selectedArgs, observations, completedEffects, resume);
    if (prepared.kind === 'finished') return prepared;
    const { toolSet, selection } = prepared;
    const outcome = yield* this.executeSelected(input, toolSet, observations, completedEffects, selection, emit);
    if (outcome.kind === 'finished') return { kind: 'finished', reason: outcome.reason };
    return {
      kind: 'effect',
      signalKind: observations.at(-1)?.ok ? 'tool_success' : 'tool_error',
    };
  }

  private async prepareGraphTool(
    input: RunInput,
    node: Extract<DecisionGraphNode, { kind: 'tool' }>,
    selectedCandidate: string,
    selectedArgs: Record<string, unknown>,
    observations: SystemOneObservation[],
    completedEffects: Set<string>,
    resume?: SystemOneResumeState,
  ): Promise<{ kind: 'finished'; reason: string; metadata: Record<string, unknown> } | { kind: 'prepared'; toolSet: DomainToolSet; selection: SelectedStep }> {
    const toolSet = await input.resolveTools();
    const toolName = node.selectedCandidate ? selectedCandidate.slice(5) : node.toolId;
    if (!toolSet[toolName] || (node.selectedCandidate && !selectedCandidate.startsWith('tool:'))) {
      return {
        kind: 'finished',
        reason: 'unavailable_reference',
        metadata: { code: 'SYSTEM_ONE_ACTION_NOT_AVAILABLE', toolName },
      };
    }
    const schema = await this.schemaOf(toolSet[toolName].inputSchema);
    const selection = this.graphToolSelection({
      node,
      toolName,
      schema,
      selectedCandidate,
      selectedArgs,
      observations,
      completedEffects,
      resume,
    });
    if (!selection)
      return {
        kind: 'finished',
        reason: 'unavailable_reference',
        metadata: { code: 'SYSTEM_ONE_PRIOR_RESULT_UNAVAILABLE' },
      };
    return { kind: 'prepared', toolSet, selection };
  }

  private graphToolSelection(input: {
    node: Extract<DecisionGraphNode, { kind: 'tool' }>;
    toolName: string;
    schema: unknown;
    selectedCandidate: string;
    selectedArgs: Record<string, unknown>;
    observations: SystemOneObservation[];
    completedEffects: Set<string>;
    resume?: SystemOneResumeState;
  }): SelectedStep | null {
    const { node, toolName, schema, selectedCandidate, selectedArgs, observations, completedEffects, resume } = input;
    if (resume)
      return {
        kind: 'tool',
        toolName,
        schema,
        args: resume.values,
        toolCallId: resume.toolCallId,
      };
    if (node.argumentSource === 'user_input') return this.graphInputCheckpoint(node.id, toolName, schema, observations, completedEffects);
    const args = this.graphToolArguments(node, selectedCandidate, selectedArgs, observations);
    if (!args) return null;
    return { kind: 'tool', toolName, schema, args, toolCallId: randomUUID() };
  }

  private graphInputCheckpoint(
    nodeId: string,
    toolName: string,
    schema: unknown,
    observations: SystemOneObservation[],
    completedEffects: Set<string>,
  ): SelectedStep {
    return {
      kind: 'input',
      checkpoint: {
        requestId: randomUUID(),
        toolCallId: randomUUID(),
        toolName,
        schema: schema as Record<string, unknown>,
        observations: [...observations],
        completedEffectFingerprints: [...completedEffects],
        graphNodeId: nodeId,
      },
    };
  }

  private graphToolArguments(
    node: Extract<DecisionGraphNode, { kind: 'tool' }>,
    selectedCandidate: string,
    selectedArgs: Record<string, unknown>,
    observations: SystemOneObservation[],
  ): Record<string, unknown> | null {
    if (node.argumentSource === 'fixed') return node.arguments ?? {};
    if (node.argumentSource === 'prior_result') return this.priorResultArguments(observations, selectedCandidate);
    if (node.argumentSource === 'prior_result_item') return this.priorResultItemArguments(observations, selectedCandidate);
    return selectedArgs;
  }

  private priorResultArguments(observations: SystemOneObservation[], selectedCandidate: string): Record<string, unknown> | null {
    const selectedId = selectedCandidate.startsWith('result:') ? selectedCandidate.slice(7) : null;
    const observation = selectedId ? observations.find((item) => item.toolCallId === selectedId && item.ok) : observations.findLast((item) => item.ok);
    const result = observation?.result;
    return result && typeof result === 'object' && !Array.isArray(result) ? { ...result } : null;
  }

  /**
   * Resolves a Tool's arguments from a SINGLE element of a prior array result. `selectedCandidate`
   * is `item:<toolCallId>:<index>` (produced by the `prior_result_items` catalog). Symmetric to
   * `priorResultArguments`: only an object element yields arguments (`{ ...item }`); a scalar, an
   * array, or an out-of-range/missing element returns null so the caller routes the graph's error
   * path via `unavailable_reference`.
   */
  private priorResultItemArguments(observations: SystemOneObservation[], selectedCandidate: string): Record<string, unknown> | null {
    if (!selectedCandidate.startsWith('item:')) return null;
    const separator = selectedCandidate.lastIndexOf(':');
    const toolCallId = selectedCandidate.slice(5, separator);
    const index = Number(selectedCandidate.slice(separator + 1));
    const observation = observations.find((item) => item.toolCallId === toolCallId && item.ok);
    if (!observation || !Array.isArray(observation.result) || !Number.isInteger(index) || index < 0 || index >= observation.result.length) return null;
    const item = observation.result[index];
    return item && typeof item === 'object' && !Array.isArray(item) ? { ...item } : null;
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
        tools: await input.resolveTools(),
        defaultResponses: input.defaultResponses,
        observations,
      });
      selected = this.terminalDecision(selectedCandidate, snapshot.actions.get(selectedCandidate), observations);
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
    node: Extract<DecisionGraphNode, { kind: 'choice' | 'noul' | 'score' }>,
    candidates: ChoiceCandidate[],
    observations: SystemOneObservation[],
  ): DecisionQuestion {
    if (node.kind === 'noul') return { kind: 'noul', id: node.id, prompt: node.prompt };
    if (node.kind === 'score')
      return {
        kind: 'score',
        id: node.id,
        prompt: node.prompt,
        legend: node.legend,
      };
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

  private async *executeStep(
    input: RunInput,
    toolSet: DomainToolSet,
    observations: SystemOneObservation[],
    completedEffects: Set<string>,
    pending: SystemOneResumeState | undefined,
    emit: (part: MessageStreamChunk) => MessageStreamChunk,
  ): AsyncGenerator<MessageStreamChunk, StepOutcome, unknown> {
    const selection = await this.selectStep(input, toolSet, observations, pending);
    return yield* this.executeSelected(input, toolSet, observations, completedEffects, selection, emit);
  }

  private async *executeSelected(
    input: RunInput,
    toolSet: DomainToolSet,
    observations: SystemOneObservation[],
    completedEffects: Set<string>,
    selection: SelectedStep,
    emit: (part: MessageStreamChunk) => MessageStreamChunk,
  ): AsyncGenerator<MessageStreamChunk, StepOutcome, unknown> {
    if (selection.kind === 'terminal') {
      for (const part of selection.terminal.parts) yield emit(part);
      return { kind: 'terminal', terminal: selection.terminal };
    }
    return await (yield* this.executeSelectedTool(input, toolSet, observations, completedEffects, selection, emit));
  }

  private async *executeSelectedTool(
    input: RunInput,
    toolSet: DomainToolSet,
    observations: SystemOneObservation[],
    completedEffects: Set<string>,
    selection: Exclude<SelectedStep, { kind: 'terminal' }>,
    emit: (part: MessageStreamChunk) => MessageStreamChunk,
  ): AsyncGenerator<MessageStreamChunk, StepOutcome, unknown> {
    const prepared = await (yield* this.resolveSelectedArgs(input, selection, emit));
    if (prepared.kind === 'finished') return prepared;
    const { toolName, schema, toolCallId, args } = prepared;
    const fingerprint = JSON.stringify([toolName, args]);
    if (completedEffects.has(fingerprint)) return { kind: 'finished', reason: 'repeated_effect' };
    yield emit({ type: 'tool-call', toolCallId, toolName, input: args });
    const outcome = await this.invokeSelected(input, toolSet, { toolName, args, schema, toolCallId, fingerprint }, observations, completedEffects);
    yield emit(outcome);
    if (outcome.type === 'tool-error' && input.signal?.aborted) return { kind: 'finished', reason: 'cancelled' };
    return { kind: 'continue' };
  }

  private async *resolveSelectedArgs(
    input: RunInput,
    selection: Exclude<SelectedStep, { kind: 'terminal' }>,
    emit: (part: MessageStreamChunk) => MessageStreamChunk,
  ): AsyncGenerator<
    MessageStreamChunk,
    | {
        kind: 'args';
        toolName: string;
        schema: unknown;
        toolCallId: string;
        args: Record<string, unknown>;
      }
    | { kind: 'finished'; reason: string },
    unknown
  > {
    if (selection.kind === 'tool')
      return {
        kind: 'args',
        toolName: selection.toolName,
        schema: selection.schema,
        toolCallId: selection.toolCallId,
        args: selection.args,
      };
    const saved = await input.onInputRequest?.(selection.checkpoint);
    yield emit({
      type: 'closed-input-request',
      requestId: selection.checkpoint.requestId,
      version: saved?.version ?? 1,
      schema: selection.checkpoint.schema,
    });
    if (!input.awaitInput) return { kind: 'finished', reason: 'waiting_input' };
    return {
      kind: 'args',
      toolName: selection.checkpoint.toolName,
      schema: selection.checkpoint.schema,
      toolCallId: selection.checkpoint.toolCallId,
      args: await input.awaitInput(selection.checkpoint),
    };
  }

  private async selectStep(
    input: RunInput,
    toolSet: DomainToolSet,
    observations: SystemOneObservation[],
    pending?: SystemOneResumeState,
  ): Promise<SelectedStep> {
    if (pending)
      return {
        kind: 'tool',
        toolName: pending.toolName,
        schema: pending.schema,
        toolCallId: pending.toolCallId,
        args: pending.values,
      };
    const { snapshot, decision } = await this.chooseDecision(input, toolSet, observations);
    const action = snapshot.actions.get(decision.id);
    const terminal = this.terminalDecision(decision.id, action, observations);
    if (terminal) return { kind: 'terminal', terminal };
    if (action?.type !== 'tool') throw new Error('SYSTEM_ONE_ACTION_NOT_AVAILABLE');
    const toolName = action.toolName;
    const tool = toolSet[toolName];
    if (!tool) throw new Error('SYSTEM_ONE_ACTION_NOT_AVAILABLE');
    const schema = await this.schemaOf(tool.inputSchema);
    const args = await this.chooseArguments(input, toolName, schema, observations);
    const toolCallId = randomUUID();
    if (args !== null) return { kind: 'tool', toolName, schema, args, toolCallId };
    // The default (non-graph) arg-selection path is fully autonomous and never prompts a human.
    // A required arg with no enumerable/grounded candidates and no derivable free text is an
    // autonomous failure surfaced as `unavailable_reference`, not a `user_input` checkpoint.
    return {
      kind: 'terminal',
      terminal: this.unavailableArgumentTerminal(toolName),
    };
  }

  private unavailableArgumentTerminal(toolName: string): TerminalStep {
    return {
      text: '',
      reason: 'unavailable_reference',
      metadata: {
        source: 'unavailable_reference',
        code: 'SYSTEM_ONE_ARGUMENT_UNAVAILABLE',
        toolName,
      },
      parts: [{ type: 'finish', finishReason: 'unavailable_reference' }],
    };
  }

  private async invokeSelected(
    input: RunInput,
    toolSet: DomainToolSet,
    selected: {
      toolName: string;
      args: Record<string, unknown>;
      schema: unknown;
      toolCallId: string;
      fingerprint: string;
    },
    observations: SystemOneObservation[],
    completedEffects: Set<string>,
  ): Promise<MessageStreamChunk> {
    const { toolName, args, schema, toolCallId, fingerprint } = selected;
    try {
      const agentToolInvoker = input.invokeAgentTool;
      const result = await this.tools.invoke({
        toolName,
        args,
        decisionSchema: schema,
        resolveLiveTools: input.resolveTools,
        signal: input.signal,
        toolCallId,
        emit: input.onToolLifecycle ?? (() => {}),
        ...(agentToolInvoker && !toolSet[toolName]?.execute ? { delegate: () => agentToolInvoker(toolName, args, toolCallId) } : {}),
      });
      completedEffects.add(fingerprint);
      observations.push({ toolCallId, toolName, ok: true, result });
      return { type: 'tool-result', toolCallId, toolName, output: result };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      observations.push({ toolCallId, toolName, ok: false, error: message });
      return { type: 'tool-error', toolCallId, toolName, error: message };
    }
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

  private async chooseDecision(input: RunInput, toolSet: DomainToolSet, observations: SystemOneObservation[]) {
    const snapshot = this.snapshots.build({
      tools: toolSet,
      defaultResponses: input.defaultResponses,
      observations,
    });
    const resultCandidates: ChoiceCandidate[] = this.resultCandidates(observations);
    const candidates = [
      ...snapshot.candidates.filter((candidate) => candidate.id !== 'blocked').slice(0, 254 - resultCandidates.length),
      ...resultCandidates,
      {
        id: 'blocked',
        description: 'Stop because no authorized action can make progress',
      },
    ];
    const state = this.states.compose({
      systemPrompt: input.systemPrompt,
      instructionBlocks: input.instructionBlocks,
      userMessages: input.userMessages,
      observations: snapshot.observations,
    });
    const decision = this.codec.decodeNextAction(await input.choice(this.codec.encodeNextAction(state, candidates, input.model), input.signal), candidates);
    return { snapshot, decision };
  }

  private async chooseArguments(
    input: RunInput,
    toolName: string,
    schema: unknown,
    observations: SystemOneObservation[],
  ): Promise<Record<string, unknown> | null> {
    if (!schema || typeof schema !== 'object') return {};
    const shape = schema as {
      properties?: Record<string, { type?: string; enum?: unknown[]; const?: unknown; default?: unknown }>;
      required?: string[];
    };
    const args: Record<string, unknown> = {};
    for (const property of shape.required ?? []) {
      const field = shape.properties?.[property];
      if (!field) return null;
      const values =
        field.enum ??
        ('const' in field ? [field.const] : 'default' in field ? [field.default] : this.groundedValues(toolName, property, observations, input.workspaceRoot));
      if (!values?.length) {
        // No enumerable/grounded candidates. Constrained args (non-string) genuinely cannot be
        // resolved autonomously → fail (caller routes the error path), never prompt a human.
        // Free-text args (e.g. `question`/`prompt`/`query`/`input`/`task`) are resolved from the
        // available context so the run stays fully autonomous with no human in the loop.
        const derived = this.deriveFreeTextArgument(field, property, input, observations);
        if (derived === null) return null;
        args[property] = derived;
        continue;
      }
      const candidates = values.slice(0, 255).map((value, index) => ({
        id: `value:${index}`,
        description: String(value),
      }));
      const state = this.states.compose({
        systemPrompt: input.systemPrompt,
        instructionBlocks: input.instructionBlocks,
        userMessages: input.userMessages,
        observations,
      });
      const request = this.codec.encodeFollowUpChoice(state, 'argument', candidates, input.model, property);
      const selected = this.codec.decodeFollowUpChoice(await input.choice(request, input.signal), 'argument', candidates, property);
      args[property] = values[Number(selected.id.slice(6))];
    }
    return args;
  }

  private groundedValues(toolName: string, property: string, observations: SystemOneObservation[], workspaceRoot?: string): string[] {
    if (property !== 'path') return [];
    if (toolName === 'file_list' || toolName === 'dir_list') return workspaceRoot ? [workspaceRoot] : [];
    if (toolName !== 'file_read') return [];
    const listed = observations
      .filter((item) => item.ok && ['file_list', 'dir_list'].includes(item.toolName))
      .flatMap((item) => (typeof item.result === 'string' ? (item.result.match(/\b[A-Za-z0-9._/-]+\.[A-Za-z0-9]{1,12}\b/g) ?? []) : []));
    return [...new Set(listed)].slice(0, 255);
  }

  /**
   * Resolves a required argument that has no enumerable or grounded candidates without ever
   * prompting a human. A free-text/string arg (e.g. `question`, `prompt`, `query`, `input`,
   * `task`, `message`, `text`) is derived from the most relevant available context — the latest
   * user message, or the accumulated observation context — so autonomous flows (advisor/subagent
   * consultation) proceed by passing the user's question straight through. A constrained
   * (non-string) arg cannot be safely invented, so it returns `null`: the caller treats that as an
   * autonomous failure (graph error path / `unavailable_reference`) rather than a human checkpoint.
   */
  private deriveFreeTextArgument(field: { type?: string }, property: string, input: RunInput, observations: SystemOneObservation[]): string | null {
    const freeTextNames = ['question', 'prompt', 'query', 'input', 'task', 'message', 'text', 'instruction', 'instructions'];
    const isStringType = field.type === undefined || field.type === 'string';
    if (!isStringType && !freeTextNames.includes(property)) return null;
    const latestUserMessage = input.userMessages.at(-1)?.trim();
    if (latestUserMessage) return latestUserMessage;
    const observationContext = observations
      .filter((item) => item.ok)
      .map((item) => (typeof item.result === 'string' ? item.result : this.renderResult(item.result)))
      .filter((text) => text.trim().length > 0)
      .join('\n\n')
      .trim();
    return observationContext.length > 0 ? observationContext : null;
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
      .filter((observation) => observation.ok)
      .slice(-16)
      .map((observation) => ({
        id: `result:${observation.toolCallId}`,
        description: `Return the result of ${observation.toolName} to the user`,
      }));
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
