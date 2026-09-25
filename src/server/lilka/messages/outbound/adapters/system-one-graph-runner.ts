import { routeDecisionGraph } from '@/server/lilka/messages/domain/services/decision-graph-router';
import { presentSystemOneResult } from '@/server/lilka/messages/domain/services/system-one-result-presentation';
import type { SystemOneObservation } from '@/server/lilka/messages/domain/types/system-one-resume.types';
import type { DecisionAnswer, DecisionGraphNode, DecisionGraphV1 } from '@/server/shared/types/decision-graph';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';

type QuestionNode = Extract<DecisionGraphNode, { kind: 'choice' | 'noul' | 'score' }>;
type ToolNode = Extract<DecisionGraphNode, { kind: 'tool' }>;
type TerminalNode = Extract<DecisionGraphNode, { kind: 'terminal' }>;
type QuestionOutcome =
  | { kind: 'answer'; answer: DecisionAnswer | { kind: 'error' }; args?: Record<string, unknown>; error?: string }
  | { kind: 'finished'; reason: string; metadata?: Record<string, unknown> };
type ToolOutcome = { kind: 'effect'; signalKind: 'tool_success' | 'tool_error' } | { kind: 'finished'; reason: string; metadata?: Record<string, unknown> };
type TerminalOutcome = { text: string; reason: string; metadata: Record<string, unknown>; parts: MessageStreamChunk[] };
type RunEnd = { kind: 'end'; reason: string; metadata?: Record<string, unknown> };
type RunNode = { kind: 'node'; node: DecisionGraphNode };
type StepResult = RunEnd | RunNode;
type QueuedRoute = { nodeId: string; priority: number; edgeId: string };
// A terminal node has already emitted its own text/finish parts (`terminal: true`);
// any other end emitted nothing and must be closed with a synthetic finish signal.
type ExecuteEnd = { kind: 'end'; text: string; reason: string; metadata?: Record<string, unknown>; terminal?: boolean };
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
  private readonly path: Array<{ nodeId: string; kind: string; answer?: unknown; routeId?: string; effect?: string }> = [];
  private queue: QueuedRoute[];
  private steps = 0;

  constructor(
    private readonly graph: DecisionGraphV1,
    private readonly port: GraphRunnerPort,
    private readonly signal?: AbortSignal,
    maxSteps?: number,
    observations: SystemOneObservation[] = [],
    completedEffects: Set<string> = new Set(),
    resume?: { nodeId: string; candidate: string; args: Record<string, unknown> },
  ) {
    this.nodes = new Map(graph.nodes.map((node) => [node.id, node]));
    const startNodeId = resume?.nodeId ?? graph.entryNodeId;
    this.queue = startNodeId ? [{ nodeId: startNodeId, priority: -1, edgeId: '' }] : [];
    this.maxSteps = Math.min(maxSteps ?? graph.maxSteps, graph.maxSteps);
    this.context = { selectedCandidate: resume?.candidate ?? '', selectedArgs: resume?.args ?? {}, observations, completedEffects, providerCalls: 0 };
  }

  private readonly maxSteps: number;

  async *run(): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    if (!this.graph.entryNodeId) return yield* this.finishNonTerminal('unconfigured', { code: 'DECISION_GRAPH_UNCONFIGURED' });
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
    const text = this.lastSuccessfulResultText();
    if (!text) return this.finish('', reason, metadata);
    yield this.emit({ type: 'text-delta', text });
    yield this.emit({ type: 'finish', finishReason: 'stop' });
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
    if (!node) return { kind: 'end', reason: 'invalid_graph', metadata: { code: `DECISION_GRAPH_NODE_UNAVAILABLE:${nodeId}` } };
    if ('enabled' in node && !node.enabled) return { kind: 'end', reason: 'disabled_node', metadata: { code: `DECISION_GRAPH_NODE_DISABLED:${nodeId}` } };
    return { kind: 'node', node };
  }

  private async *execute(node: DecisionGraphNode): AsyncGenerator<MessageStreamChunk, ExecuteResult, unknown> {
    if (node.kind === 'terminal') return await (yield* this.executeTerminal(node));
    if (node.kind === 'tool') return await (yield* this.executeTool(node));
    return await (yield* this.executeQuestion(node));
  }

  private async *executeTerminal(node: TerminalNode): AsyncGenerator<MessageStreamChunk, ExecuteEnd, unknown> {
    const terminal = await this.port.terminal(node, this.context);
    for (const part of terminal.parts) yield this.emit(part);
    this.path.push({ nodeId: node.id, kind: node.kind, effect: terminal.reason });
    return { kind: 'end', text: terminal.text, reason: terminal.reason, metadata: terminal.metadata, terminal: true };
  }

  private async *executeTool(node: ToolNode): AsyncGenerator<MessageStreamChunk, ExecuteResult, unknown> {
    const outcome = await (yield* this.port.tool(node, this.context, (part) => this.emit(part)));
    if (outcome.kind === 'finished') return { kind: 'end', text: '', reason: outcome.reason, metadata: outcome.metadata };
    this.path.push({ nodeId: node.id, kind: node.kind, effect: outcome.signalKind });
    return this.route(node.id, { kind: outcome.signalKind }, true);
  }

  private async *executeQuestion(node: QuestionNode): AsyncGenerator<MessageStreamChunk, ExecuteResult, unknown> {
    const outcome = await (yield* this.port.question(node, this.context, (part) => this.emit(part)));
    if (outcome.kind === 'finished') return { kind: 'end', text: '', reason: outcome.reason, metadata: outcome.metadata };
    if (outcome.args) this.context.selectedArgs = outcome.args;
    if (outcome.answer.kind === 'choice' && !(node.kind === 'choice' && node.sources.includes('schema_arguments')))
      this.context.selectedCandidate = outcome.answer.selectedId;
    if (outcome.error) this.path.push({ nodeId: node.id, kind: node.kind, effect: outcome.error });
    this.path.push({ nodeId: node.id, kind: node.kind, answer: outcome.answer });
    return this.route(node.id, outcome.answer, false);
  }

  private route(nodeId: string, answer: DecisionAnswer | { kind: 'error' } | { kind: 'tool_success' } | { kind: 'tool_error' }, tool: boolean): ExecuteResult {
    try {
      const routes = routeDecisionGraph(this.graph, [{ nodeId, answer }]);
      for (const route of routes) this.path.push({ nodeId, kind: 'route', routeId: route.edge.id });
      this.queue = [...routes.map((route) => ({ nodeId: route.target.id, priority: route.edge.priority, edgeId: route.edge.id })), ...this.queue];
      this.queue.sort((left, right) => this.compareQueuedRoutes(left, right));
      return { kind: 'continue' };
    } catch (error) {
      if (tool && error instanceof Error && error.message.startsWith('DECISION_GRAPH_ROUTE_MISSING'))
        return this.queue.length ? { kind: 'continue' } : { kind: 'end', text: '', reason: 'graph_complete' };
      return { kind: 'end', text: '', reason: 'invalid_route', metadata: { code: error instanceof Error ? error.message : String(error) } };
    }
  }

  private questionFirst(nodeId: string): number {
    const node = this.nodes.get(nodeId);
    return node && ['choice', 'noul', 'score'].includes(node.kind) ? 0 : 1;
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
