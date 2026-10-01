import type { GraphSignal } from '@/server/lilka/messages/domain/services/decision-graph-router';
import { routeDecisionGraph } from '@/server/lilka/messages/domain/services/decision-graph-router';
import { presentSystemOneResult } from '@/server/lilka/messages/domain/services/system-one-result-presentation';
import type { SystemOneObservation } from '@/server/lilka/messages/domain/types/system-one-resume.types';
import type { DecisionAnswer, DecisionGraphNode, DecisionGraphV1 } from '@/server/shared/types/decision-graph';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';

type QuestionNode = Extract<DecisionGraphNode, { kind: 'choice' | 'noul' | 'score' }>;
type GroupNode = Extract<DecisionGraphNode, { kind: 'group' }>;
type DecisionNode = Extract<DecisionGraphNode, { kind: 'decision' }>;
type ToolNode = Extract<DecisionGraphNode, { kind: 'tool' }>;
type TerminalNode = Extract<DecisionGraphNode, { kind: 'terminal' }>;
type QuestionOutcome =
  | {
      kind: 'answer';
      answer: DecisionAnswer | { kind: 'error' };
      args?: Record<string, unknown>;
      error?: string;
    }
  | { kind: 'finished'; reason: string; metadata?: Record<string, unknown> };
// A group produces one answer per member in ONE provider call. `answers` is keyed by
// member id; a member absent from the map is treated as abstain by the caller/codec.
// A whole-response decode failure is a GROUP-LEVEL error routed via the `error` port.
type GroupOutcome =
  | {
      kind: 'answers';
      answers: Record<string, DecisionAnswer | { kind: 'error' }>;
    }
  | { kind: 'error' }
  | { kind: 'finished'; reason: string; metadata?: Record<string, unknown> };
type ToolOutcome = { kind: 'effect'; signalKind: 'tool_success' | 'tool_error' } | { kind: 'finished'; reason: string; metadata?: Record<string, unknown> };
// The outcome of a decision node's SINGLE provider call + assembly execution. `finished`
// ends the run (budget/support). `error` routes the decision's node-level `error` port
// (a whole-response decode failure). `assembled` carries the winning route (if any) and
// one outcome per executed tool plan; the runner turns these into the route/plan
// GraphSignals the router fans out (terminal-cut by precedence).
type DecisionRunOutcome =
  | {
      kind: 'assembled';
      answers: Record<string, DecisionAnswer | { kind: 'error' }>;
      route: { id: string } | null;
      plans: Array<{ planId: string; ok: boolean }>;
    }
  // The decision picked a deliverable candidate (prior result, default response, blocked):
  // the run ends presenting it instead of routing.
  | {
      kind: 'terminal';
      answers: Record<string, DecisionAnswer | { kind: 'error' }>;
      terminal: TerminalOutcome;
    }
  | { kind: 'error' }
  | { kind: 'finished'; reason: string; metadata?: Record<string, unknown> };
type TerminalOutcome = {
  text: string;
  reason: string;
  metadata: Record<string, unknown>;
  parts: MessageStreamChunk[];
};
type RunEnd = {
  kind: 'end';
  reason: string;
  metadata?: Record<string, unknown>;
};
type RunNode = { kind: 'node'; node: DecisionGraphNode };
type StepResult = RunEnd | RunNode;
type QueuedRoute = { nodeId: string; priority: number; edgeId: string };
// A terminal node has already emitted its own text/finish parts (`terminal: true`);
// any other end emitted nothing and must be closed with a synthetic finish signal.
type ExecuteEnd = {
  kind: 'end';
  text: string;
  reason: string;
  metadata?: Record<string, unknown>;
  terminal?: boolean;
};
type ExecuteResult = ExecuteEnd | { kind: 'continue' };

export type GraphRunnerContext = {
  selectedCandidate: string;
  selectedArgs: Record<string, unknown>;
  observations: SystemOneObservation[];
  completedEffects: Set<string>;
  providerCalls: number;
};
export type GraphRunnerPort = {
  question: (
    node: QuestionNode,
    context: GraphRunnerContext,
    emit: (part: MessageStreamChunk) => MessageStreamChunk,
  ) => AsyncGenerator<MessageStreamChunk, QuestionOutcome, unknown>;
  // Sends ALL of a group's members in ONE provider call and returns a per-member
  // answer map. Analogous to `question()` but for the single-call group node.
  group: (
    node: GroupNode,
    context: GraphRunnerContext,
    emit: (part: MessageStreamChunk) => MessageStreamChunk,
  ) => AsyncGenerator<MessageStreamChunk, GroupOutcome, unknown>;
  // Executes a decision in ONE provider call, evaluates its assembly deterministically,
  // and runs the gated tool plans (yielding the same tool-call/result chunks a tool node
  // does). Returns the winning route + per-plan outcomes; the runner fans these out into
  // the route/plan GraphSignals and routes them by precedence with terminal-cut.
  decision: (
    node: DecisionNode,
    context: GraphRunnerContext,
    emit: (part: MessageStreamChunk) => MessageStreamChunk,
  ) => AsyncGenerator<MessageStreamChunk, DecisionRunOutcome, unknown>;
  tool: (
    node: ToolNode,
    context: GraphRunnerContext,
    emit: (part: MessageStreamChunk) => MessageStreamChunk,
  ) => AsyncGenerator<MessageStreamChunk, ToolOutcome, unknown>;
  terminal: (node: TerminalNode, context: GraphRunnerContext) => Promise<TerminalOutcome>;
};

/** Traverses only persisted graph edges; the port supplies live provider and Tool operations. */
export class SystemOneGraphRunner {
  private readonly nodes: Map<string, DecisionGraphNode>;
  private readonly context: GraphRunnerContext;
  private readonly parts: MessageStreamChunk[] = [];
  private readonly path: Array<{
    nodeId: string;
    kind: string;
    answer?: unknown;
    routeId?: string;
    effect?: string;
  }> = [];
  private queue: QueuedRoute[];
  private steps = 0;

  constructor(
    private readonly graph: DecisionGraphV1,
    private readonly port: GraphRunnerPort,
    private readonly signal?: AbortSignal,
    maxSteps?: number,
    observations: SystemOneObservation[] = [],
    completedEffects: Set<string> = new Set(),
    resume?: {
      nodeId: string;
      candidate: string;
      args: Record<string, unknown>;
    },
  ) {
    this.nodes = new Map(graph.nodes.map((node) => [node.id, node]));
    const startNodeId = resume?.nodeId ?? graph.entryNodeId;
    this.queue = startNodeId ? [{ nodeId: startNodeId, priority: -1, edgeId: '' }] : [];
    this.maxSteps = Math.min(maxSteps ?? graph.maxSteps, graph.maxSteps);
    this.context = {
      selectedCandidate: resume?.candidate ?? '',
      selectedArgs: resume?.args ?? {},
      observations,
      completedEffects,
      providerCalls: 0,
    };
  }

  private readonly maxSteps: number;

  async *run(): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    if (!this.graph.entryNodeId)
      return yield* this.finishNonTerminal('unconfigured', {
        code: 'DECISION_GRAPH_UNCONFIGURED',
      });
    while (this.queue.length) {
      const step = this.next();
      if (step.kind === 'end') return yield* this.finishNonTerminal(step.reason, step.metadata);
      const outcome = await (yield* this.execute(step.node));
      if (outcome.kind === 'end') {
        // A terminal node already emitted its own text/finish parts. A non-terminal
        // end is delegated to finishNonTerminal, which renders the last Tool result
        // and closes the stream when the loop stalled with work left unpresented
        // (repeated_effect/step_limit) — otherwise the client shows no result and
        // the turn appears to hang after the last Tool call.
        if (outcome.terminal) return this.finish(outcome.text, outcome.reason, outcome.metadata);
        return yield* this.finishNonTerminal(outcome.reason, outcome.metadata);
      }
    }
    return yield* this.finishNonTerminal('graph_complete');
  }

  /**
   * Closes a run that exhausted its loop budget without a terminal node presenting
   * the work it already did. When the model selected a Tool but never routed the
   * result back to the user (so the run stops on `repeated_effect`/`step_limit`),
   * the run would otherwise return empty text and no `finish` chunk — the client
   * shows no response and the turn appears to hang. Rendering the last successful
   * Tool result and emitting a `finish` chunk turns that dead end into a real reply.
   *
   * Every other non-terminal end keeps its original contract: `graph_complete`
   * (an intentional effect-only graph), `waiting_input` (suspended), `cancelled`,
   * and structural errors emit no synthetic parts.
   */
  private async *finishNonTerminal(reason: string, metadata?: Record<string, unknown>): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    if (reason !== 'repeated_effect' && reason !== 'step_limit') return this.finish('', reason, metadata);
    const text = this.lastSuccessfulResultText() || 'Action Surface step limit reached before a final response was selected.';
    yield this.emit({ type: 'text-delta', text });
    yield this.emit({ type: 'finish', finishReason: reason });
    return this.finish(text, reason, metadata);
  }

  private lastSuccessfulResultText(): string {
    const result = this.context.observations.findLast((observation) => observation.ok)?.result;
    return presentSystemOneResult(result);
  }

  private next(): StepResult {
    if (this.signal?.aborted) return { kind: 'end', reason: 'cancelled' };
    if (++this.steps > this.maxSteps) return { kind: 'end', reason: 'step_limit' };
    const nodeId = this.queue.shift()?.nodeId;
    if (!nodeId) return { kind: 'end', reason: 'graph_complete' };
    const node = this.nodes.get(nodeId);
    if (!node)
      return {
        kind: 'end',
        reason: 'invalid_graph',
        metadata: { code: `DECISION_GRAPH_NODE_UNAVAILABLE:${nodeId}` },
      };
    if ('enabled' in node && !node.enabled)
      return {
        kind: 'end',
        reason: 'disabled_node',
        metadata: { code: `DECISION_GRAPH_NODE_DISABLED:${nodeId}` },
      };
    return { kind: 'node', node };
  }

  private async *execute(node: DecisionGraphNode): AsyncGenerator<MessageStreamChunk, ExecuteResult, unknown> {
    if (node.kind === 'terminal') return await (yield* this.executeTerminal(node));
    if (node.kind === 'tool') return await (yield* this.executeTool(node));
    if (node.kind === 'group') return await (yield* this.executeGroup(node));
    if (node.kind === 'decision') return await (yield* this.executeDecision(node));
    return await (yield* this.executeQuestion(node));
  }

  private async *executeTerminal(node: TerminalNode): AsyncGenerator<MessageStreamChunk, ExecuteEnd, unknown> {
    const terminal = await this.port.terminal(node, this.context);
    for (const part of terminal.parts) yield this.emit(part);
    this.path.push({
      nodeId: node.id,
      kind: node.kind,
      effect: terminal.reason,
    });
    return {
      kind: 'end',
      text: terminal.text,
      reason: terminal.reason,
      metadata: terminal.metadata,
      terminal: true,
    };
  }

  private async *executeTool(node: ToolNode): AsyncGenerator<MessageStreamChunk, ExecuteResult, unknown> {
    const outcome = await (yield* this.port.tool(node, this.context, (part) => this.emit(part)));
    if (outcome.kind === 'finished')
      return {
        kind: 'end',
        text: '',
        reason: outcome.reason,
        metadata: outcome.metadata,
      };
    this.path.push({
      nodeId: node.id,
      kind: node.kind,
      effect: outcome.signalKind,
    });
    return this.route(node.id, { kind: outcome.signalKind }, true);
  }

  private async *executeQuestion(node: QuestionNode): AsyncGenerator<MessageStreamChunk, ExecuteResult, unknown> {
    const outcome = await (yield* this.port.question(node, this.context, (part) => this.emit(part)));
    if (outcome.kind === 'finished')
      return {
        kind: 'end',
        text: '',
        reason: outcome.reason,
        metadata: outcome.metadata,
      };
    if (outcome.args) this.context.selectedArgs = outcome.args;
    if (outcome.answer.kind === 'choice' && !(node.kind === 'choice' && node.sources.includes('schema_arguments')))
      this.context.selectedCandidate = outcome.answer.selectedId;
    if (outcome.error)
      this.path.push({
        nodeId: node.id,
        kind: node.kind,
        effect: outcome.error,
      });
    this.path.push({
      nodeId: node.id,
      kind: node.kind,
      answer: outcome.answer,
    });
    return this.route(node.id, outcome.answer, false);
  }

  private route(nodeId: string, answer: DecisionAnswer | { kind: 'error' } | { kind: 'tool_success' } | { kind: 'tool_error' }, tool: boolean): ExecuteResult {
    try {
      const routes = routeDecisionGraph(this.graph, [{ nodeId, answer }]);
      for (const route of routes) this.path.push({ nodeId, kind: 'route', routeId: route.edge.id });
      this.queue = [
        ...routes.map((route) => ({
          nodeId: route.target.id,
          priority: route.edge.priority,
          edgeId: route.edge.id,
        })),
        ...this.queue,
      ];
      this.queue.sort((left, right) => this.compareQueuedRoutes(left, right));
      return { kind: 'continue' };
    } catch (error) {
      if (tool && error instanceof Error && error.message.startsWith('DECISION_GRAPH_ROUTE_MISSING'))
        return this.queue.length ? { kind: 'continue' } : { kind: 'end', text: '', reason: 'graph_complete' };
      return {
        kind: 'end',
        text: '',
        reason: 'invalid_route',
        metadata: {
          code: error instanceof Error ? error.message : String(error),
        },
      };
    }
  }

  /**
   * Executes a group node: encodes ALL members and sends them in ONE provider call
   * (the port's `group()` bumps the provider budget by exactly +1, not +N), then maps
   * each member's answer to a signal carrying `memberId` so the router emits the
   * composite `${memberId}:${port}`. `routeDecisionGraph` iterates the signals and cuts
   * at the first terminal by priority. A whole-call failure/finish is handled as a
   * group-level end (no signals), preserving the existing non-terminal end contract.
   */
  private async *executeGroup(node: GroupNode): AsyncGenerator<MessageStreamChunk, ExecuteResult, unknown> {
    const outcome = await (yield* this.port.group(node, this.context, (part) => this.emit(part)));
    if (outcome.kind === 'finished')
      return {
        kind: 'end',
        text: '',
        reason: outcome.reason,
        metadata: outcome.metadata,
      };
    // A whole-call decode failure routes the GROUP-LEVEL `error` port (one signal, no memberId).
    if (outcome.kind === 'error') {
      this.path.push({
        nodeId: node.id,
        kind: node.kind,
        effect: 'SYSTEM_ONE_PROVIDER_ERROR',
      });
      return this.routeManySignals(node.id, [{ nodeId: node.id, answer: { kind: 'error' } }]);
    }
    const signals: GraphSignal[] = node.members.map((member) => ({
      nodeId: node.id,
      memberId: member.id,
      answer: outcome.answers[member.id] ?? ({ kind: 'abstain' } as const),
    }));
    for (const signal of signals)
      this.path.push({
        nodeId: node.id,
        kind: node.kind,
        answer: { memberId: signal.memberId, ...signal.answer },
      });
    return this.routeManySignals(node.id, signals);
  }

  /**
   * Executes a decision node: the port makes ONE provider call, evaluates the assembly,
   * and runs the gated tool plans (emitting their tool-call/result chunks). The winning
   * route becomes one `route:<id>` signal and each executed plan a `plan:<id>:success|:error`
   * signal (via the `decision` discriminator). `routeManySignals` fans them out and cuts at
   * the first terminal by precedence. A whole-call decode failure routes the node-level
   * `error` port; a finish/budget end closes the run (transport failures propagate inside
   * the port, exactly like a group).
   */
  private async *executeDecision(node: DecisionNode): AsyncGenerator<MessageStreamChunk, ExecuteResult, unknown> {
    const outcome = await (yield* this.port.decision(node, this.context, (part) => this.emit(part)));
    if (outcome.kind === 'finished')
      return {
        kind: 'end',
        text: '',
        reason: outcome.reason,
        metadata: outcome.metadata,
      };
    // A whole-response decode failure routes the decision's node-level `error` port.
    if (outcome.kind === 'error') {
      this.path.push({
        nodeId: node.id,
        kind: node.kind,
        effect: 'SYSTEM_ONE_PROVIDER_ERROR',
      });
      return this.routeManySignals(node.id, [{ nodeId: node.id, answer: { kind: 'error' } }]);
    }
    const signals: GraphSignal[] = [];
    // Record each question's SAFE answer for the inspection surface (no prompt/arg is ever
    // stored — only the answer discriminator + calibrated numbers/ids the schema whitelists).
    for (const [questionId, answer] of Object.entries(outcome.answers)) this.path.push({ nodeId: node.id, kind: node.kind, answer: { questionId, ...answer } });
    if (outcome.kind === 'terminal') {
      for (const part of outcome.terminal.parts) yield this.emit(part);
      this.path.push({ nodeId: node.id, kind: node.kind, effect: outcome.terminal.reason });
      return { kind: 'end', text: outcome.terminal.text, reason: outcome.terminal.reason, metadata: outcome.terminal.metadata, terminal: true };
    }
    // The winning route (if any) fans out first as a `route:<id>` signal; the path records
    // it as a routeId entry (the inspection surface) without leaking any prompt/arg.
    if (outcome.route) {
      signals.push({ nodeId: node.id, answer: { kind: 'abstain' }, decision: { kind: 'route', routeId: outcome.route.id } });
      this.path.push({ nodeId: node.id, kind: node.kind, routeId: outcome.route.id });
    }
    // Each executed tool plan fans out as a `plan:<id>:success|:error` effect signal.
    for (const plan of outcome.plans) {
      signals.push({ nodeId: node.id, answer: { kind: 'abstain' }, decision: { kind: 'plan', planId: plan.planId, ok: plan.ok } });
      this.path.push({ nodeId: node.id, kind: node.kind, effect: `plan:${plan.planId}:${plan.ok ? 'success' : 'error'}` });
    }
    // A decision that produced no route and no plan is inert (nothing to route); end the
    // step cleanly so the run continues with whatever else is queued (or completes).
    if (signals.length === 0 && Object.values(outcome.answers).length > 0 && Object.values(outcome.answers).every((answer) => answer.kind === 'abstain')) {
      return this.routeManySignals(node.id, [{ nodeId: node.id, answer: { kind: 'abstain' } }]);
    }
    if (signals.length === 0) return this.queue.length ? { kind: 'continue' } : { kind: 'end', text: '', reason: 'graph_complete' };
    return this.routeDecisionSignals(node.id, signals);
  }

  /**
   * Fans out a decision's route/plan signals. Like `routeManySignals` but a decision may
   * legitimately produce a plan effect port that isn't wired to any edge (fire-and-forget
   * tool plan). A `ROUTE_MISSING` is only fatal when NOTHING routed and the queue is empty;
   * otherwise the run continues (mirrors the tool node's missing-effect tolerance).
   */
  private routeDecisionSignals(nodeId: string, signals: GraphSignal[]): ExecuteResult {
    try {
      const routes = routeDecisionGraph(this.graph, signals);
      for (const route of routes) this.path.push({ nodeId, kind: 'route', routeId: route.edge.id });
      this.queue = [
        ...routes.map((route) => ({
          nodeId: route.target.id,
          priority: route.edge.priority,
          edgeId: route.edge.id,
        })),
        ...this.queue,
      ];
      this.queue.sort((left, right) => this.compareQueuedRoutes(left, right));
      return { kind: 'continue' };
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('DECISION_GRAPH_ROUTE_MISSING'))
        return this.queue.length ? { kind: 'continue' } : { kind: 'end', text: '', reason: 'graph_complete' };
      return {
        kind: 'end',
        text: '',
        reason: 'invalid_route',
        metadata: {
          code: error instanceof Error ? error.message : String(error),
        },
      };
    }
  }

  private routeManySignals(nodeId: string, signals: GraphSignal[]): ExecuteResult {
    try {
      const routes = routeDecisionGraph(this.graph, signals);
      for (const route of routes) this.path.push({ nodeId, kind: 'route', routeId: route.edge.id });
      this.queue = [
        ...routes.map((route) => ({
          nodeId: route.target.id,
          priority: route.edge.priority,
          edgeId: route.edge.id,
        })),
        ...this.queue,
      ];
      this.queue.sort((left, right) => this.compareQueuedRoutes(left, right));
      return { kind: 'continue' };
    } catch (error) {
      return {
        kind: 'end',
        text: '',
        reason: 'invalid_route',
        metadata: {
          code: error instanceof Error ? error.message : String(error),
        },
      };
    }
  }

  private questionFirst(nodeId: string): number {
    const node = this.nodes.get(nodeId);
    return node && ['choice', 'noul', 'score', 'group', 'decision'].includes(node.kind) ? 0 : 1;
  }

  private compareQueuedRoutes(left: QueuedRoute, right: QueuedRoute): number {
    const questionRank = this.questionFirst(left.nodeId) - this.questionFirst(right.nodeId);
    if (questionRank) return questionRank;
    const leftNode = this.nodes.get(left.nodeId);
    const rightNode = this.nodes.get(right.nodeId);
    if (leftNode && rightNode && 'order' in leftNode && 'order' in rightNode && leftNode.order !== rightNode.order) return leftNode.order - rightNode.order;
    return left.priority - right.priority || left.edgeId.localeCompare(right.edgeId);
  }

  private emit(part: MessageStreamChunk): MessageStreamChunk {
    this.parts.push(part);
    return part;
  }

  private finish(text: string, reason: string, terminal?: Record<string, unknown>): AssistantGenerationResult {
    return {
      text,
      streamParts: this.parts,
      finishReason: reason,
      providerMetadata: {
        engine: 'system-one',
        graphRevision: this.graph.revision,
        graphVersion: this.graph.version,
        graphPath: this.path,
        observations: this.context.observations,
        completedEffectFingerprints: [...this.context.completedEffects],
        ...(terminal ? { terminal } : {}),
      },
    };
  }
}
