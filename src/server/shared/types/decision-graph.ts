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
  legend: z.array(z.object({ id, label: z.string().trim().min(1), value: z.number().finite() })).min(1).max(32),
  ranges: z.array(z.object({ id, minimum: z.number().finite(), maximum: z.number().finite() })).min(1).max(32),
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
export const DecisionGraphV1Schema = z.object({
  version: z.literal(1),
  revision: z.number().int().nonnegative(),
  entryNodeId: id.nullable(),
  maxSteps: z.number().int().min(1).max(256),
  maxProviderCalls: z.number().int().min(1).max(256),
  nodes: z.array(DecisionGraphNodeSchema).max(128),
  edges: z.array(DecisionGraphEdgeSchema).max(512),
}).superRefine((graph, ctx) => {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const seenNodes = new Set<string>();
  graph.nodes.forEach((node, index) => {
    if (seenNodes.has(node.id)) ctx.addIssue({ code: 'custom', path: ['nodes', index, 'id'], message: 'Duplicate node ID' });
    seenNodes.add(node.id);
    if (node.kind === 'choice') {
      const seenOptions = new Set<string>();
      node.options.forEach((option, optionIndex) => {
        if (seenOptions.has(option.id)) ctx.addIssue({ code: 'custom', path: ['nodes', index, 'options', optionIndex, 'id'], message: 'Duplicate option ID' });
        seenOptions.add(option.id);
      });
    }
    if (node.kind === 'score') {
      node.ranges.forEach((range, rangeIndex) => {
        if (range.minimum > range.maximum) ctx.addIssue({ code: 'custom', path: ['nodes', index, 'ranges', rangeIndex], message: 'Invalid score range' });
        if (node.ranges.some((earlier, earlierIndex) => earlierIndex < rangeIndex && range.minimum <= earlier.maximum && earlier.minimum <= range.maximum)) {
          ctx.addIssue({ code: 'custom', path: ['nodes', index, 'ranges', rangeIndex], message: 'Overlapping score range' });
        }
      });
    }
  });
  if (graph.entryNodeId !== null && !nodes.has(graph.entryNodeId)) ctx.addIssue({ code: 'custom', path: ['entryNodeId'], message: 'Entry node is missing' });
  const seenEdges = new Set<string>();
  graph.edges.forEach((edge, index) => {
    if (seenEdges.has(edge.id)) ctx.addIssue({ code: 'custom', path: ['edges', index, 'id'], message: 'Duplicate edge ID' });
    seenEdges.add(edge.id);
    if (!nodes.has(edge.from)) ctx.addIssue({ code: 'custom', path: ['edges', index, 'from'], message: 'Source node is missing' });
    if (!nodes.has(edge.to)) ctx.addIssue({ code: 'custom', path: ['edges', index, 'to'], message: 'Target node is missing' });
    const source = nodes.get(edge.from);
    if (source?.kind === 'terminal') ctx.addIssue({ code: 'custom', path: ['edges', index, 'from'], message: 'Terminal cannot have outgoing edges' });
    if (source?.kind === 'choice' && !['error', 'abstain', ...source.options.map((option) => option.id), ...source.sources, ...(source.sources.includes('schema_arguments') ? ['selected'] : [])].includes(edge.port)) {
      ctx.addIssue({ code: 'custom', path: ['edges', index, 'port'], message: 'Unknown choice port' });
    }
    if (source?.kind === 'noul' && !['match', 'nonmatch', 'error', 'abstain'].includes(edge.port)) {
      ctx.addIssue({ code: 'custom', path: ['edges', index, 'port'], message: 'Unknown Noul port' });
    }
    if (source?.kind === 'score' && !['error', 'abstain', ...source.ranges.map((range) => range.id)].includes(edge.port)) {
      ctx.addIssue({ code: 'custom', path: ['edges', index, 'port'], message: 'Unknown Score port' });
    }
  });
  // Finite run budgets bound all cycles, including cycles without a terminal edge.
});

export type DecisionGraphV1 = z.infer<typeof DecisionGraphV1Schema>;
export type DecisionGraphNode = z.infer<typeof DecisionGraphNodeSchema>;
export type DecisionGraphEdge = z.infer<typeof DecisionGraphEdgeSchema>;
