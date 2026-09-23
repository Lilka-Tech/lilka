import { z } from 'zod';

const id = z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/);
const prompt = z.string().trim().min(1).max(2_000);
const priority = z.number().int().min(0).max(1_000);

const choiceNode = z.object({
  id,
  kind: z.literal('choice'),
  prompt,
  enabled: z.boolean(),
  order: priority,
  options: z.array(z.object({ id, description: z.string().trim().min(1).max(1_000) })).max(255),
  sources: z.array(z.enum(['authorized_tools', 'default_responses', 'prior_results', 'schema_arguments'])).max(4),
});
const noulNode = z.object({
  id,
  kind: z.literal('noul'),
  prompt,
  enabled: z.boolean(),
  order: priority,
  threshold: z.number().min(0).max(1),
});
const scoreNode = z.object({
  id,
  kind: z.literal('score'),
  prompt,
  enabled: z.boolean(),
  order: priority,
  legend: z
    .array(
      z.object({
        id,
        label: z.string().trim().min(1),
        value: z.number().finite(),
      }),
    )
    .min(2)
    .max(10),
  ranges: z
    .array(
      z.object({
        id,
        minimum: z.number().finite(),
        maximum: z.number().finite(),
      }),
    )
    .min(1)
    .max(32),
});
const toolNode = z.object({
  id,
  kind: z.literal('tool'),
  toolId: id,
  selectedCandidate: z.boolean().optional(),
  argumentSource: z.enum(['fixed', 'schema_choice', 'user_input', 'prior_result']),
  arguments: z.record(z.string(), z.unknown()).optional(),
});
const terminalNode = z.object({
  id,
  kind: z.literal('terminal'),
  result: z.enum(['completed', 'blocked']),
  selectedCandidate: z.enum(['default_response', 'prior_result']).optional(),
  reason: z.string().max(1_000).optional(),
});
export const DecisionGraphNodeSchema = z.discriminatedUnion('kind', [choiceNode, noulNode, scoreNode, toolNode, terminalNode]);
export const DecisionGraphEdgeSchema = z.object({
  id,
  from: id,
  port: id,
  to: id,
  priority,
  enabled: z.boolean(),
});
type GraphNode = z.infer<typeof DecisionGraphNodeSchema>;
type GraphEdge = z.infer<typeof DecisionGraphEdgeSchema>;

function validateChoice(node: Extract<GraphNode, { kind: 'choice' }>, index: number, ctx: z.RefinementCtx): void {
  const seen = new Set<string>();
  node.options.forEach((option, optionIndex) => {
    if (seen.has(option.id)) ctx.addIssue({ code: 'custom', path: ['nodes', index, 'options', optionIndex, 'id'], message: 'Duplicate option ID' });
    seen.add(option.id);
  });
}

function validateScore(node: Extract<GraphNode, { kind: 'score' }>, index: number, ctx: z.RefinementCtx): void {
  node.ranges.forEach((range, rangeIndex) => {
    if (range.minimum > range.maximum) ctx.addIssue({ code: 'custom', path: ['nodes', index, 'ranges', rangeIndex], message: 'Invalid score range' });
    if (node.ranges.some((earlier, earlierIndex) => earlierIndex < rangeIndex && range.minimum <= earlier.maximum && earlier.minimum <= range.maximum)) {
      ctx.addIssue({ code: 'custom', path: ['nodes', index, 'ranges', rangeIndex], message: 'Overlapping score range' });
    }
  });
}

function validateNodes(nodes: GraphNode[], entryNodeId: string | null, ctx: z.RefinementCtx): Map<string, GraphNode> {
  const byId = new Map<string, GraphNode>();
  nodes.forEach((node, index) => {
    if (byId.has(node.id)) ctx.addIssue({ code: 'custom', path: ['nodes', index, 'id'], message: 'Duplicate node ID' });
    byId.set(node.id, node);
    if (node.kind === 'choice') validateChoice(node, index, ctx);
    if (node.kind === 'score') validateScore(node, index, ctx);
  });
  if (entryNodeId !== null && !byId.has(entryNodeId)) ctx.addIssue({ code: 'custom', path: ['entryNodeId'], message: 'Entry node is missing' });
  return byId;
}

function validPort(source: GraphNode | undefined, port: string): boolean {
  if (!source) return true;
  if (source.kind === 'tool') return ['success', 'error'].includes(port);
  if (source.kind === 'terminal') return false;
  if (source.kind === 'noul') return ['match', 'nonmatch', 'error', 'abstain'].includes(port);
  if (source.kind === 'score') return ['error', 'abstain', ...source.ranges.map((range) => range.id)].includes(port);
  return [
    'error',
    'abstain',
    ...source.options.map((option) => option.id),
    ...source.sources,
    ...(source.sources.includes('schema_arguments') ? ['selected'] : []),
  ].includes(port);
}

function validateEdge(edge: GraphEdge, index: number, nodes: Map<string, GraphNode>, ctx: z.RefinementCtx): void {
  if (!nodes.has(edge.from)) ctx.addIssue({ code: 'custom', path: ['edges', index, 'from'], message: 'Source node is missing' });
  if (!nodes.has(edge.to)) ctx.addIssue({ code: 'custom', path: ['edges', index, 'to'], message: 'Target node is missing' });
  const source = nodes.get(edge.from);
  if (!validPort(source, edge.port))
    ctx.addIssue({
      code: 'custom',
      path: ['edges', index, source?.kind === 'terminal' ? 'from' : 'port'],
      message: source?.kind === 'terminal' ? 'Terminal cannot have outgoing edges' : 'Unknown question port',
    });
}

function validateEdges(edges: GraphEdge[], nodes: Map<string, GraphNode>, ctx: z.RefinementCtx): void {
  const seen = new Set<string>();
  edges.forEach((edge, index) => {
    if (seen.has(edge.id)) ctx.addIssue({ code: 'custom', path: ['edges', index, 'id'], message: 'Duplicate edge ID' });
    seen.add(edge.id);
    validateEdge(edge, index, nodes, ctx);
  });
}

export const DecisionGraphV1Schema = z
  .object({
    version: z.literal(1),
    revision: z.number().int().nonnegative(),
    entryNodeId: id.nullable(),
    maxSteps: z.number().int().min(1).max(256),
    maxProviderCalls: z.number().int().min(1).max(256),
    nodes: z.array(DecisionGraphNodeSchema).max(128),
    edges: z.array(DecisionGraphEdgeSchema).max(512),
  })
  .superRefine((graph, ctx) => {
    const nodes = validateNodes(graph.nodes, graph.entryNodeId, ctx);
    validateEdges(graph.edges, nodes, ctx);
  });

export type DecisionGraphV1 = z.infer<typeof DecisionGraphV1Schema>;
export type DecisionGraphNode = z.infer<typeof DecisionGraphNodeSchema>;
export type DecisionGraphEdge = z.infer<typeof DecisionGraphEdgeSchema>;

export type DecisionAnswer =
  | {
      kind: 'choice';
      selectedId: string;
      confidence?: number;
      probabilities?: Record<string, number>;
    }
  | { kind: 'noul'; probabilityTrue: number }
  | {
      kind: 'score';
      expected: number;
      confidence?: number;
      probabilities: Record<string, number>;
    }
  | { kind: 'abstain' };
