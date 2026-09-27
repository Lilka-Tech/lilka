import { z } from 'zod';
import { AgentDefaultResponsesSchema } from '@/server/shared/types/agent-default-response';

const id = z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/);
const prompt = z.string().trim().min(1).max(2_000);
const priority = z.number().int().min(0).max(1_000);
// Optional, additive visual-grouping fields for question nodes. They are purely
// presentational: the UI lays out nodes that share a `groupId` in one lane,
// ordered by `groupOrder`. The runtime/codec/router ignore them — each node is
// still ONE provider call (a real single-call group is future Phase 5).
const groupId = id.optional();
const groupOrder = priority.optional();

const choiceNode = z.object({
  id,
  kind: z.literal('choice'),
  prompt,
  enabled: z.boolean(),
  order: priority,
  groupId,
  groupOrder,
  options: z.array(z.object({ id, description: z.string().trim().min(1).max(1_000) })).max(255),
  sources: z.array(z.enum(['authorized_tools', 'default_responses', 'prior_results', 'prior_result_items', 'schema_arguments'])).max(5),
});
const noulNode = z.object({
  id,
  kind: z.literal('noul'),
  prompt,
  enabled: z.boolean(),
  order: priority,
  groupId,
  groupOrder,
  threshold: z.number().min(0).max(1),
});
const scoreNode = z.object({
  id,
  kind: z.literal('score'),
  prompt,
  enabled: z.boolean(),
  order: priority,
  groupId,
  groupOrder,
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
// Phase 5 — real single-call `group` node. A group bundles N sub-questions
// (`members`) of MIXED types (choice/noul/score) that are all sent to the provider
// in ONE call and routed by a COMPOSITE port `${memberId}:${port}`. This is why a
// group costs +1 provider call for N questions (vs. N separate nodes at +N).
//
// Each member reuses the existing choice/noul/score shape (prompt + per-type fields)
// but carries its own `id`, unique within the group. To keep single-call execution
// unambiguous, members are "pure" questions: a choice member may NOT select dynamic
// candidates (authorized_tools/prior_results/prior_result_items/default_responses/
// schema_arguments) — those explode into runtime-derived candidates whose ids cannot
// be enumerated at authoring time and whose selection drives per-node execution
// (arguments/tools/terminals). See `validateGroup`.
const memberChoice = z.object({
  id,
  kind: z.literal('choice'),
  prompt,
  options: z
    .array(z.object({ id, description: z.string().trim().min(1).max(1_000) }))
    .min(1)
    .max(255),
  // Retained for shape parity with `choiceNode`; group members must keep this empty
  // (enforced by `validateGroup`) so a group answer never triggers dynamic execution.
  sources: z
    .array(z.enum(['authorized_tools', 'default_responses', 'prior_results', 'prior_result_items', 'schema_arguments']))
    .max(5)
    .default([]),
});
const memberNoul = z.object({
  id,
  kind: z.literal('noul'),
  prompt,
  threshold: z.number().min(0).max(1),
});
const memberScore = z.object({
  id,
  kind: z.literal('score'),
  prompt,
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
const memberQuestion = z.discriminatedUnion('kind', [memberChoice, memberNoul, memberScore]);
const groupNode = z.object({
  id,
  kind: z.literal('group'),
  prompt: prompt.optional(),
  enabled: z.boolean(),
  order: priority,
  groupId,
  groupOrder,
  members: z.array(memberQuestion).min(1).max(8),
});
const toolNode = z.object({
  id,
  kind: z.literal('tool'),
  toolId: id,
  selectedCandidate: z.boolean().optional(),
  argumentSource: z.enum(['fixed', 'schema_choice', 'user_input', 'prior_result', 'prior_result_item']),
  arguments: z.record(z.string(), z.unknown()).optional(),
});
const terminalNode = z.object({
  id,
  kind: z.literal('terminal'),
  result: z.enum(['completed', 'blocked']),
  selectedCandidate: z.enum(['default_response', 'prior_result', 'prior_result_item']).optional(),
  reason: z.string().max(1_000).optional(),
});
export const DecisionGraphNodeSchema = z.discriminatedUnion('kind', [choiceNode, noulNode, scoreNode, groupNode, toolNode, terminalNode]);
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
    if (seen.has(option.id))
      ctx.addIssue({
        code: 'custom',
        path: ['nodes', index, 'options', optionIndex, 'id'],
        message: 'Duplicate option ID',
      });
    seen.add(option.id);
  });
}

function validateScore(node: Extract<GraphNode, { kind: 'score' }>, index: number, ctx: z.RefinementCtx): void {
  node.ranges.forEach((range, rangeIndex) => {
    if (range.minimum > range.maximum)
      ctx.addIssue({
        code: 'custom',
        path: ['nodes', index, 'ranges', rangeIndex],
        message: 'Invalid score range',
      });
    if (node.ranges.some((earlier, earlierIndex) => earlierIndex < rangeIndex && range.minimum <= earlier.maximum && earlier.minimum <= range.maximum)) {
      ctx.addIssue({
        code: 'custom',
        path: ['nodes', index, 'ranges', rangeIndex],
        message: 'Overlapping score range',
      });
    }
  });
}

type GroupMember = z.infer<typeof memberQuestion>;

/** Terminal per-member ports every member exposes, PLUS its per-type answer ports. */
function memberPorts(member: GroupMember): string[] {
  if (member.kind === 'noul') return ['match', 'nonmatch', 'error', 'abstain'];
  if (member.kind === 'score') return ['error', 'abstain', ...member.ranges.map((range) => range.id)];
  return ['error', 'abstain', ...member.options.map((option) => option.id)];
}

/**
 * A group's valid ports: group-level `error`/`abstain` (a failed/abstained provider
 * call for the whole group) plus every composite `${memberId}:${port}` where `port`
 * is a valid answer port of that member's type. Composite ports let one group answer
 * route each member independently.
 */
function validateGroup(node: Extract<GraphNode, { kind: 'group' }>, index: number, ctx: z.RefinementCtx): void {
  const seen = new Set<string>();
  node.members.forEach((member, memberIndex) => {
    if (seen.has(member.id))
      ctx.addIssue({
        code: 'custom',
        path: ['nodes', index, 'members', memberIndex, 'id'],
        message: 'Duplicate member ID',
      });
    seen.add(member.id);
    // v1: members are PURE questions. A choice member selecting dynamic candidates would
    // explode into runtime-derived ids and per-node execution the single-call group cannot
    // disambiguate, so forbid non-empty `sources`.
    if (member.kind === 'choice' && member.sources.length > 0)
      ctx.addIssue({
        code: 'custom',
        path: ['nodes', index, 'members', memberIndex, 'sources'],
        message: 'Group members cannot select dynamic candidates',
      });
    if (member.kind === 'choice') {
      const optionIds = new Set<string>();
      member.options.forEach((option, optionIndex) => {
        if (optionIds.has(option.id))
          ctx.addIssue({
            code: 'custom',
            path: ['nodes', index, 'members', memberIndex, 'options', optionIndex, 'id'],
            message: 'Duplicate option ID',
          });
        optionIds.add(option.id);
      });
    }
    if (member.kind === 'score')
      member.ranges.forEach((range, rangeIndex) => {
        if (range.minimum > range.maximum)
          ctx.addIssue({
            code: 'custom',
            path: ['nodes', index, 'members', memberIndex, 'ranges', rangeIndex],
            message: 'Invalid score range',
          });
      });
  });
}

function validateNodes(nodes: GraphNode[], entryNodeId: string | null, ctx: z.RefinementCtx): Map<string, GraphNode> {
  const byId = new Map<string, GraphNode>();
  nodes.forEach((node, index) => {
    if (byId.has(node.id))
      ctx.addIssue({
        code: 'custom',
        path: ['nodes', index, 'id'],
        message: 'Duplicate node ID',
      });
    byId.set(node.id, node);
    if (node.kind === 'choice') validateChoice(node, index, ctx);
    if (node.kind === 'score') validateScore(node, index, ctx);
    if (node.kind === 'group') validateGroup(node, index, ctx);
  });
  if (entryNodeId !== null && !byId.has(entryNodeId))
    ctx.addIssue({
      code: 'custom',
      path: ['entryNodeId'],
      message: 'Entry node is missing',
    });
  return byId;
}

function validGroupPort(source: Extract<GraphNode, { kind: 'group' }>, port: string): boolean {
  if (port === 'error' || port === 'abstain') return true;
  const separator = port.indexOf(':');
  if (separator <= 0) return false;
  const memberId = port.slice(0, separator);
  const memberPort = port.slice(separator + 1);
  const member = source.members.find((candidate) => candidate.id === memberId);
  return Boolean(member) && memberPorts(member as GroupMember).includes(memberPort);
}

function validPort(source: GraphNode | undefined, port: string): boolean {
  if (!source) return true;
  if (source.kind === 'tool') return ['success', 'error'].includes(port);
  if (source.kind === 'terminal') return false;
  if (source.kind === 'group') return validGroupPort(source, port);
  if (source.kind === 'noul') return ['match', 'nonmatch', 'error', 'abstain'].includes(port);
  if (source.kind === 'score') return ['error', 'abstain', ...source.ranges.map((range) => range.id)].includes(port);
  // A choice that exposes `prior_result_items` explodes the last array result into per-element
  // candidates whose ids are `item:<toolCallId>:<index>`. Those ids are runtime-derived, so they
  // cannot be enumerated at authoring time — accept any `item:` port as a specific per-item route
  // (the aggregate `prior_result_items` port still matches any item, preserving Phase 1 behavior).
  if (port.startsWith('item:')) return true;
  return [
    'error',
    'abstain',
    ...source.options.map((option) => option.id),
    ...source.sources,
    ...(source.sources.includes('schema_arguments') ? ['selected'] : []),
  ].includes(port);
}

function validateEdge(edge: GraphEdge, index: number, nodes: Map<string, GraphNode>, ctx: z.RefinementCtx): void {
  if (!nodes.has(edge.from))
    ctx.addIssue({
      code: 'custom',
      path: ['edges', index, 'from'],
      message: 'Source node is missing',
    });
  if (!nodes.has(edge.to))
    ctx.addIssue({
      code: 'custom',
      path: ['edges', index, 'to'],
      message: 'Target node is missing',
    });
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
    if (seen.has(edge.id))
      ctx.addIssue({
        code: 'custom',
        path: ['edges', index, 'id'],
        message: 'Duplicate edge ID',
      });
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
    defaultResponses: AgentDefaultResponsesSchema.default([]),
  })
  .superRefine((graph, ctx) => {
    const nodes = validateNodes(graph.nodes, graph.entryNodeId, ctx);
    validateEdges(graph.edges, nodes, ctx);
  });

export type DecisionGraphV1 = z.infer<typeof DecisionGraphV1Schema>;
export type DecisionGraphNode = z.infer<typeof DecisionGraphNodeSchema>;
export type DecisionGraphEdge = z.infer<typeof DecisionGraphEdgeSchema>;
export type DecisionGraphGroupMember = z.infer<typeof memberQuestion>;

/**
 * The per-member answer ports a group member of the given type exposes (its type's
 * answer ports plus `error`/`abstain`). The router and the UI compose these with the
 * member id to form the `${memberId}:${port}` routing port. Exported so both reuse
 * the exact same per-type port logic the schema validates against.
 */
export function groupMemberPorts(member: DecisionGraphGroupMember): string[] {
  return memberPorts(member);
}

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
