import { randomUUID } from 'node:crypto';
import type { ToolLifecycleEvent } from '@/server/lilka/tools/application/services/tool-hook-lifecycle.service';
import type { AgentDefaultResponse } from '@/server/shared/types/agent-default-response';
import type { DecisionGraphNode, DecisionGraphV1 } from '@/server/shared/types/decision-graph';
import type { AssistantGenerationResult, DomainToolSet, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import type { SystemOneObservation, SystemOnePendingInput, SystemOneResumeState } from '../../domain/types/system-one-resume.types';
import { SystemOneGraphRunner } from './system-one-graph-runner';
import { SystemOneSnapshotAdapter } from './system-one-snapshot.adapter';
import { SystemOneStateAdapter } from './system-one-state.adapter';
import { SystemOneToolInvocationAdapter } from './tool-invocation.adapter';
import { type ChoiceCandidate, type ChoiceRequest, TypeSafeChoiceCodec } from './typesafe-choice.codec';
import { type DecisionQuestion, type DecisionRequest, TypeSafeQuestionCodec } from './typesafe-question.codec';

export type { SystemOneObservation, SystemOnePendingInput, SystemOneResumeState } from '../../domain/types/system-one-resume.types';

type TerminalStep = { text: string; reason: string; metadata: Record<string, unknown>; parts: MessageStreamChunk[] };
type SelectedStep =
  | { kind: 'terminal'; terminal: TerminalStep }
  | { kind: 'input'; checkpoint: SystemOnePendingInput }
  | { kind: 'tool'; toolName: string; schema: unknown; args: Record<string, unknown>; toolCallId: string };
type StepOutcome = { kind: 'terminal'; terminal: TerminalStep } | { kind: 'finished'; reason: string } | { kind: 'continue' };
type Choice = (request: ChoiceRequest, signal?: AbortSignal) => Promise<unknown>;
type GraphAnswerResult =
  | {
      kind: 'answer';
      answer: import('@/server/shared/types/decision-graph').DecisionAnswer | { kind: 'error' };
      args?: Record<string, unknown>;
      error?: string;
    }
  | { kind: 'finished'; reason: string; metadata?: Record<string, unknown> };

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
    const observations: SystemOneObservation[] = [...(input.resume?.observations ?? [])];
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
      providerMetadata: { engine: 'system-one', observations, completedEffectFingerprints: [...completedEffects], ...(terminal ? { terminal } : {}) },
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

  private async *runConfigured(input: RunInput, graph: DecisionGraphV1): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    const resumeNodeId = input.resume ? this.resumeGraphNode(graph, input.resume) : undefined;
    const runner = new SystemOneGraphRunner(
      graph,
      {
        question: (node, context, emit) => {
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
          return this.graphAnswer(input, boundedInput, graph, node, context.selectedCandidate, context.observations, context.completedEffects, budget, emit);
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
      [...(input.resume?.observations ?? [])],
      new Set(input.resume?.completedEffectFingerprints ?? []),
      resumeNodeId && input.resume ? { nodeId: resumeNodeId, candidate: `tool:${input.resume.toolName}`, args: input.resume.values } : undefined,
    );
    const result = await (yield* runner.run());
    return { ...result, providerMetadata: { ...result.providerMetadata, graphEngine: input.engineId ?? input.model } };
  }

  private resumeGraphNode(graph: DecisionGraphV1, resume: SystemOneResumeState): string {
    const matches = graph.nodes.filter((node) => node.kind === 'tool' && (node.selectedCandidate || node.toolId === resume.toolName));
    const selected = resume.graphNodeId ? matches.find((node) => node.id === resume.graphNodeId) : matches.length === 1 ? matches[0] : undefined;
    if (!selected) throw new Error('SYSTEM_ONE_RESUME_TOOL_ROUTE_UNAVAILABLE');
    return selected.id;
  }

  private async *graphAnswer(
    input: RunInput,
    boundedInput: RunInput,
    graph: DecisionGraphV1,
    node: Extract<DecisionGraphNode, { kind: 'choice' | 'noul' | 'score' }>,
    selectedCandidate: string,
    observations: SystemOneObservation[],
    completedEffects: Set<string>,
    budget: { calls: number },
    emit: (part: MessageStreamChunk) => MessageStreamChunk,
  ): AsyncGenerator<MessageStreamChunk, GraphAnswerResult, unknown> {
    if (node.kind === 'choice' && node.sources.includes('schema_arguments')) {
      return await (yield* this.graphArguments(input, boundedInput, graph, node.id, selectedCandidate, observations, completedEffects, emit));
    }
    return this.graphProviderAnswer(input, graph, node, observations, budget);
  }

  private async *graphArguments(
    input: RunInput,
    boundedInput: RunInput,
    graph: DecisionGraphV1,
    questionNodeId: string,
    selectedCandidate: string,
    observations: SystemOneObservation[],
    completedEffects: Set<string>,
    emit: (part: MessageStreamChunk) => MessageStreamChunk,
  ): AsyncGenerator<MessageStreamChunk, GraphAnswerResult, unknown> {
    const toolName = selectedCandidate.slice(5);
    const tool = (await input.resolveTools())[toolName];
    if (!selectedCandidate.startsWith('tool:') || !tool)
      return { kind: 'finished', reason: 'unavailable_reference', metadata: { code: 'SYSTEM_ONE_ACTION_NOT_AVAILABLE', toolName } };
    const schema = await this.schemaOf(tool.inputSchema);
    const args = await this.chooseArguments(boundedInput, toolName, schema, observations);
    if (args !== null) return { kind: 'answer', answer: { kind: 'choice', selectedId: 'value:0' }, args };
    const pending: SystemOnePendingInput = {
      requestId: randomUUID(),
      toolCallId: randomUUID(),
      toolName,
      schema: schema as Record<string, unknown>,
      observations,
      completedEffectFingerprints: [...completedEffects],
      graphNodeId: graph.edges.find((edge) => edge.enabled && edge.from === questionNodeId && edge.port === 'selected')?.to,
    };
    const saved = await input.onInputRequest?.(pending);
    yield emit({ type: 'closed-input-request', requestId: pending.requestId, version: saved?.version ?? 1, schema: pending.schema });
    if (!input.awaitInput) return { kind: 'finished', reason: 'waiting_input' };
    return { kind: 'answer', answer: { kind: 'choice', selectedId: 'value:0' }, args: await input.awaitInput(pending) };
  }

  private async graphProviderAnswer(
    input: RunInput,
    graph: DecisionGraphV1,
    node: Extract<DecisionGraphNode, { kind: 'choice' | 'noul' | 'score' }>,
    observations: SystemOneObservation[],
    budget: { calls: number },
  ): Promise<GraphAnswerResult> {
    const snapshot = this.snapshots.build({ tools: await input.resolveTools(), defaultResponses: input.defaultResponses, observations });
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
    if (!ask) return { kind: 'finished', reason: 'unsupported_question', metadata: { kind: question.kind } };
    try {
      const request = this.questionCodec.encode(state, question, input.model);
      return { kind: 'answer', answer: this.questionCodec.decode(await ask(request, input.signal), question) };
    } catch {
      return { kind: 'answer', answer: { kind: 'error' }, error: 'SYSTEM_ONE_PROVIDER_ERROR' };
    }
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
    return { kind: 'effect', signalKind: observations.at(-1)?.ok ? 'tool_success' : 'tool_error' };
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
      return { kind: 'finished', reason: 'unavailable_reference', metadata: { code: 'SYSTEM_ONE_ACTION_NOT_AVAILABLE', toolName } };
    }
    const schema = await this.schemaOf(toolSet[toolName].inputSchema);
    const selection = this.graphToolSelection({ node, toolName, schema, selectedCandidate, selectedArgs, observations, completedEffects, resume });
    if (!selection) return { kind: 'finished', reason: 'unavailable_reference', metadata: { code: 'SYSTEM_ONE_PRIOR_RESULT_UNAVAILABLE' } };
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
    if (resume) return { kind: 'tool', toolName, schema, args: resume.values, toolCallId: resume.toolCallId };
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
    return selectedArgs;
  }

  private priorResultArguments(observations: SystemOneObservation[], selectedCandidate: string): Record<string, unknown> | null {
    const selectedId = selectedCandidate.startsWith('result:') ? selectedCandidate.slice(7) : null;
    const observation = selectedId ? observations.find((item) => item.toolCallId === selectedId && item.ok) : observations.findLast((item) => item.ok);
    const result = observation?.result;
    return result && typeof result === 'object' && !Array.isArray(result) ? { ...result } : null;
  }

  private async graphTerminal(
    input: RunInput,
    node: Extract<DecisionGraphNode, { kind: 'terminal' }>,
    selectedCandidate: string,
    observations: SystemOneObservation[],
  ): Promise<TerminalStep> {
    let selected: TerminalStep | null = null;
    if (node.selectedCandidate) {
      const snapshot = this.snapshots.build({ tools: await input.resolveTools(), defaultResponses: input.defaultResponses, observations });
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
    if (node.kind === 'score') return { kind: 'score', id: node.id, prompt: node.prompt, legend: node.legend };
    const resultCandidates = observations
      .filter((item) => item.ok)
      .slice(-16)
      .map((item) => ({ id: `result:${item.toolCallId}`, description: `Return the result of ${item.toolName} to the user` }));
    const options = [...node.options];
    if (node.sources.includes('authorized_tools')) options.push(...candidates.filter((candidate) => candidate.id.startsWith('tool:')));
    if (node.sources.includes('default_responses')) options.push(...candidates.filter((candidate) => candidate.id.startsWith('default:')));
    if (node.sources.includes('prior_results')) options.push(...resultCandidates);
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
    const selection = await this.selectStep(input, toolSet, observations, completedEffects, pending);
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
    { kind: 'args'; toolName: string; schema: unknown; toolCallId: string; args: Record<string, unknown> } | { kind: 'finished'; reason: string },
    unknown
  > {
    if (selection.kind === 'tool')
      return { kind: 'args', toolName: selection.toolName, schema: selection.schema, toolCallId: selection.toolCallId, args: selection.args };
    const saved = await input.onInputRequest?.(selection.checkpoint);
    yield emit({ type: 'closed-input-request', requestId: selection.checkpoint.requestId, version: saved?.version ?? 1, schema: selection.checkpoint.schema });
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
    completedEffects: Set<string>,
    pending?: SystemOneResumeState,
  ): Promise<SelectedStep> {
    if (pending) return { kind: 'tool', toolName: pending.toolName, schema: pending.schema, toolCallId: pending.toolCallId, args: pending.values };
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
    return {
      kind: 'input',
      checkpoint: {
        requestId: randomUUID(),
        toolCallId,
        toolName,
        schema: schema as Record<string, unknown>,
        observations,
        completedEffectFingerprints: [...completedEffects],
      },
    };
  }

  private async invokeSelected(
    input: RunInput,
    toolSet: DomainToolSet,
    selected: { toolName: string; args: Record<string, unknown>; schema: unknown; toolCallId: string; fingerprint: string },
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
  ): { text: string; reason: string; metadata: Record<string, unknown>; parts: MessageStreamChunk[] } | null {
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
        metadata: { source: 'agent_default_response', responseId: action.responseId },
        parts: [
          { type: 'text-delta', text },
          { type: 'finish', finishReason: 'stop' },
        ],
      };
    }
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

  private async chooseDecision(input: RunInput, toolSet: DomainToolSet, observations: SystemOneObservation[]) {
    const snapshot = this.snapshots.build({ tools: toolSet, defaultResponses: input.defaultResponses, observations });
    const resultCandidates: ChoiceCandidate[] = observations
      .filter((observation) => observation.ok)
      .slice(-16)
      .map((observation) => ({ id: `result:${observation.toolCallId}`, description: `Return the result of ${observation.toolName} to the user` }));
    const candidates = [
      ...snapshot.candidates.filter((candidate) => candidate.id !== 'blocked').slice(0, 254 - resultCandidates.length),
      ...resultCandidates,
      { id: 'blocked', description: 'Stop because no authorized action can make progress' },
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
    const shape = schema as { properties?: Record<string, { type?: string; enum?: unknown[]; const?: unknown; default?: unknown }>; required?: string[] };
    const args: Record<string, unknown> = {};
    for (const property of shape.required ?? []) {
      const field = shape.properties?.[property];
      if (!field) return null;
      const values =
        field.enum ??
        ('const' in field ? [field.const] : 'default' in field ? [field.default] : this.groundedValues(toolName, property, observations, input.workspaceRoot));
      if (!values?.length) return null;
      const candidates = values.slice(0, 255).map((value, index) => ({ id: `value:${index}`, description: String(value) }));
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

  private schemaOf(schema: unknown): unknown {
    if (schema && typeof schema === 'object' && 'jsonSchema' in schema) return (schema as { jsonSchema: unknown }).jsonSchema;
    return schema;
  }

  private renderResult(result: unknown): string {
    return typeof result === 'string' ? result : (JSON.stringify(result) ?? '');
  }
}
