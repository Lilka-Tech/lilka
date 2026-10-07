import { z } from 'zod';
import { AgentDefaultResponsesSchema } from '@/server/shared/types/agent-default-response';

/** Dynamic catalog sources offered on a choice question (runtime-built option lists). */
export const DECISION_QUESTION_SOURCE_KINDS = ['authorized_tools', 'default_responses', 'prior_results', 'prior_result_items', 'schema_arguments'] as const;

/** New choice questions enable every dynamic catalog by default. */
export const DEFAULT_CHOICE_QUESTION_SOURCES = [...DECISION_QUESTION_SOURCE_KINDS];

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

// Phase 1 — Decision node ("Decision Card"). A `decision` asks N typed questions
// (choice/noul/score) in ONE provider call (like `group`), but adds an optional
// `assembly` that combines the answers deterministically ("verdict in code"): it can
// build tool plans (which tool + which arguments, each from a different answer) and
// route by precedence with confidence gating. It is ADDITIVE and back-compatible with
// the existing node kinds. See docs/design/system-one-decision-card.md.
//
// Questions reuse the choice/noul/score member shape (own `id`, prompt, per-type
// fields) but — UNLIKE group members — a choice question MAY select dynamic candidates
// (`sources`), because the assembly resolves tool/argument selection deterministically
// from the answers instead of exploding into per-node execution. See `validateDecision`.
const questionChoice = z.object({
  id,
  kind: z.literal('choice'),
  prompt,
  options: z
    .array(z.object({ id, description: z.string().trim().min(1).max(1_000) }))
    .min(1)
    .max(255),
  sources: z
    .array(z.enum(['authorized_tools', 'default_responses', 'prior_results', 'prior_result_items', 'schema_arguments']))
    .max(5)
    .default([]),
});
const questionNoul = z.object({
  id,
  kind: z.literal('noul'),
  prompt,
  threshold: z.number().min(0).max(1),
});
const questionScore = z.object({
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
const decisionQuestion = z.discriminatedUnion('kind', [questionChoice, questionNoul, questionScore]);

// A tool for a plan is either a fixed tool id or the tool chosen by a `choice` question
// whose `sources` include `authorized_tools` (enforced by `validateDecision`).
const toolRef = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('fixed'), toolId: id }),
  z.object({ kind: z.literal('fromQuestion'), questionId: id }),
]);
// A serialization-stable JSON value for authored fixed arguments.
const jsonValue: z.ZodType<unknown> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(jsonValue), z.record(z.string(), jsonValue)]),
);
// Each tool argument is sourced independently from one typed source, so a single tool
// call can combine several answers (tool from question X, arg A from a score, arg B from
// a choice). `value` uses `.optional()` so the inferred key matches the tRPC transport
// (which serializes `unknown` as an optional key).
const argSource = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('fixed'), value: jsonValue.optional() }),
  z.object({ kind: z.literal('fromQuestionChoice'), questionId: id }),
  z.object({ kind: z.literal('fromQuestionScore'), questionId: id }),
  z.object({ kind: z.literal('fromPriorResult') }),
  z.object({ kind: z.literal('fromUserInput') }),
]);
// A gate/route condition tied to one question's answer. `confidenceAtLeast` applies to
// choice or score answers (both expose a calibrated confidence).
const condition = z.discriminatedUnion('kind', [
  z.object({
    questionId: id,
    kind: z.literal('noulAtLeast'),
    threshold: z.number().min(0).max(1),
  }),
  z.object({
    questionId: id,
    kind: z.literal('scoreAtLeast'),
    level: z.number().finite(),
  }),
  z.object({ questionId: id, kind: z.literal('choiceIs'), optionId: id }),
  z.object({
    questionId: id,
    kind: z.literal('confidenceAtLeast'),
    threshold: z.number().min(0).max(1),
  }),
]);
const toolPlan = z.object({
  id,
  toolRef,
  arguments: z.record(z.string(), argSource),
  // Required arguments not mapped above are resolved from the tool's input schema
  // (enum/const/default via a follow-up choice, grounded values, free text from context).
  autoArguments: z.boolean().optional(),
  when: z.array(condition).max(16).optional(),
});
const route = z.object({
  id,
  when: z.array(condition).min(1).max(16),
  to: id,
});
const assembly = z.object({
  // Tool plans execute in declared order; each optionally gated by `when`.
  toolPlans: z.array(toolPlan).max(16).optional(),
  // Routes are evaluated by precedence — the first matching condition set wins.
  routes: z.array(route).max(32).optional(),
});
const decisionNode = z.object({
  id,
  kind: z.literal('decision'),
  prompt: prompt.optional(),
  enabled: z.boolean(),
  order: priority,
  groupId,
  groupOrder,
  questions: z.array(decisionQuestion).min(1).max(16),
  assembly: assembly.optional(),
});
// Decision Card v2 (Phase A) — the FULL node union kept ONLY as the runtime/router/runner
// type surface. The engine adapter, router, and runner still narrow on `choice`/`noul`/
// `score`/`group`/`tool` to execute legacy in-memory graphs, so this union must keep every
// kind for them to typecheck. It is DORMANT for authoring: no persisted graph accepts these
// kinds at the top level anymore — see `TopLevelDecisionGraphNodeSchema` below.
export const DecisionGraphNodeSchema = z.discriminatedUnion('kind', [choiceNode, noulNode, scoreNode, groupNode, toolNode, terminalNode, decisionNode]);

// Decision Card v2 (Phase A / approach A1) — the ONLY node kinds a persisted graph accepts
// at the TOP level: a single `decision` (N typed questions + assembly + routes) and one or
// more `terminal` end states. `choice`/`noul`/`score` survive ONLY as question TYPES inside a
// decision (see `decisionQuestion`); `group`/`tool` top-level nodes are gone. Restricting the
// authoring surface here (not the runtime union above) is deliberate: runtime execution of the
// removed kinds stays intact but unreachable for new graphs.
export const TopLevelDecisionGraphNodeSchema = z.discriminatedUnion('kind', [decisionNode, terminalNode]);
export const DecisionGraphEdgeSchema = z.object({
  id,
  from: id,
  port: id,
  to: id,
  priority,
  enabled: z.boolean(),
});
type GraphNode = z.infer<typeof DecisionGraphNodeSchema>;
// Decision Card v2 (Phase A) — the node kinds a persisted graph may hold at the TOP level.
// The Zod element stays the FULL union (so the dormant runtime/router/UI keep narrowing on
// every kind), and `validateNodes` REJECTS any top-level node outside this set at parse time.
const TOP_LEVEL_KINDS = ['decision', 'terminal'] as const;
type GraphEdge = z.infer<typeof DecisionGraphEdgeSchema>;

// Decision Card v2 (Phase A) — `validateChoice`/`validateScore`/`validateGroup` were removed:
// choice/score/group are no longer top-level nodes, so no schema-time validation runs for
// them. Their answer-port helpers (`memberPorts`, `questionPorts`, `validGroupPort`) survive
// because the dormant runtime and the exported port helpers still reference them.

type GroupMember = z.infer<typeof memberQuestion>;

/** Terminal per-member ports every member exposes, PLUS its per-type answer ports. */
function memberPorts(member: GroupMember): string[] {
  if (member.kind === 'noul') return ['match', 'nonmatch', 'error', 'abstain'];
  if (member.kind === 'score') return ['error', 'abstain', ...member.ranges.map((range) => range.id)];
  return ['error', 'abstain', ...member.options.map((option) => option.id)];
}

type DecisionQuestion = z.infer<typeof decisionQuestion>;

/** Per-question answer ports (plus `error`/`abstain`), used for composite decision ports
 * when a decision has no assembly routes — analogous to `memberPorts` for groups. */
function questionPorts(question: DecisionQuestion): string[] {
  if (question.kind === 'noul') return ['match', 'nonmatch', 'error', 'abstain'];
  if (question.kind === 'score') return ['error', 'abstain', ...question.ranges.map((range) => range.id)];
  return ['error', 'abstain', ...question.options.map((option) => option.id)];
}

// Decision Card v2 (Phase A) — `validateGroup` removed: `group` is no longer a top-level
// node kind, so no schema-time group validation runs. `validGroupPort`/`memberPorts` remain
// (referenced by the dormant runtime port logic and the exported `groupMemberPorts`).

/**
 * A decision's answers must be internally consistent: unique question ids (and unique
 * option ids per choice), every Condition/ArgSource referencing an existing question of
 * the right TYPE, a `fromQuestion` toolRef pointing at a choice that offers
 * `authorized_tools`, and unique tool-plan/route ids. Error paths point at the exact
 * offending field so the editor can highlight it.
 */
function validateDecision(node: Extract<GraphNode, { kind: 'decision' }>, index: number, ctx: z.RefinementCtx): void {
  const byQuestion = new Map<string, DecisionQuestion>();
  node.questions.forEach((question, questionIndex) => {
    if (byQuestion.has(question.id))
      ctx.addIssue({
        code: 'custom',
        path: ['nodes', index, 'questions', questionIndex, 'id'],
        message: 'Duplicate question ID',
      });
    byQuestion.set(question.id, question);
    if (question.kind === 'choice') {
      const optionIds = new Set<string>();
      question.options.forEach((option, optionIndex) => {
        if (optionIds.has(option.id))
          ctx.addIssue({
            code: 'custom',
            path: ['nodes', index, 'questions', questionIndex, 'options', optionIndex, 'id'],
            message: 'Duplicate option ID',
          });
        optionIds.add(option.id);
      });
    }
    if (question.kind === 'score')
      question.ranges.forEach((range, rangeIndex) => {
        if (range.minimum > range.maximum)
          ctx.addIssue({
            code: 'custom',
            path: ['nodes', index, 'questions', questionIndex, 'ranges', rangeIndex],
            message: 'Invalid score range',
          });
      });
  });

  const assembly = node.assembly;
  if (!assembly) return;

  const conditionAt = (cond: z.infer<typeof condition>, path: (string | number)[]): void => {
    const target = byQuestion.get(cond.questionId);
    if (!target) {
      ctx.addIssue({
        code: 'custom',
        path,
        message: 'Condition references an unknown question',
      });
      return;
    }
    if (cond.kind === 'noulAtLeast' && target.kind !== 'noul')
      ctx.addIssue({
        code: 'custom',
        path,
        message: 'noulAtLeast requires a noul question',
      });
    if (cond.kind === 'scoreAtLeast' && target.kind !== 'score')
      ctx.addIssue({
        code: 'custom',
        path,
        message: 'scoreAtLeast requires a score question',
      });
    if (cond.kind === 'choiceIs') {
      if (target.kind !== 'choice')
        ctx.addIssue({
          code: 'custom',
          path,
          message: 'choiceIs requires a choice question',
        });
      else if (!target.options.some((option) => option.id === cond.optionId))
        ctx.addIssue({
          code: 'custom',
          path,
          message: 'choiceIs references an unknown option',
        });
    }
    if (cond.kind === 'confidenceAtLeast' && target.kind !== 'choice' && target.kind !== 'score')
      ctx.addIssue({
        code: 'custom',
        path,
        message: 'confidenceAtLeast requires a choice or score question',
      });
  };

  const planIds = new Set<string>();
  assembly.toolPlans?.forEach((plan, planIndex) => {
    if (planIds.has(plan.id))
      ctx.addIssue({
        code: 'custom',
        path: ['nodes', index, 'assembly', 'toolPlans', planIndex, 'id'],
        message: 'Duplicate tool plan ID',
      });
    planIds.add(plan.id);
    if (plan.toolRef.kind === 'fromQuestion') {
      const target = byQuestion.get(plan.toolRef.questionId);
      const path = ['nodes', index, 'assembly', 'toolPlans', planIndex, 'toolRef', 'questionId'];
      if (!target || target.kind !== 'choice')
        ctx.addIssue({
          code: 'custom',
          path,
          message: 'toolRef requires an existing choice question',
        });
      else if (!target.sources.includes('authorized_tools'))
        ctx.addIssue({
          code: 'custom',
          path,
          message: 'toolRef question must offer authorized_tools',
        });
    }
    Object.entries(plan.arguments).forEach(([argName, source]) => {
      const path = ['nodes', index, 'assembly', 'toolPlans', planIndex, 'arguments', argName];
      if (source.kind === 'fromQuestionChoice') {
        const target = byQuestion.get(source.questionId);
        if (!target || target.kind !== 'choice')
          ctx.addIssue({
            code: 'custom',
            path,
            message: 'fromQuestionChoice requires an existing choice question',
          });
      }
      if (source.kind === 'fromQuestionScore') {
        const target = byQuestion.get(source.questionId);
        if (!target || target.kind !== 'score')
          ctx.addIssue({
            code: 'custom',
            path,
            message: 'fromQuestionScore requires an existing score question',
          });
      }
    });
    plan.when?.forEach((cond, condIndex) => {
      conditionAt(cond, ['nodes', index, 'assembly', 'toolPlans', planIndex, 'when', condIndex]);
    });
  });

  const routeIds = new Set<string>();
  assembly.routes?.forEach((route, routeIndex) => {
    if (routeIds.has(route.id))
      ctx.addIssue({
        code: 'custom',
        path: ['nodes', index, 'assembly', 'routes', routeIndex, 'id'],
        message: 'Duplicate route ID',
      });
    routeIds.add(route.id);
    route.when.forEach((cond, condIndex) => {
      conditionAt(cond, ['nodes', index, 'assembly', 'routes', routeIndex, 'when', condIndex]);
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
    // Decision Card v2 (Phase A / A1) — restrict the AUTHORING surface: only `decision` and
    // `terminal` are legal top-level nodes. choice/noul/score/group/tool survive in the union
    // ONLY for the dormant runtime; a persisted graph carrying one at the top level is rejected
    // here (not by the element schema, so the runtime's type narrowing stays intact).
    if (!(TOP_LEVEL_KINDS as readonly string[]).includes(node.kind))
      ctx.addIssue({
        code: 'custom',
        path: ['nodes', index, 'kind'],
        message: 'Only decision and terminal nodes are allowed at the top level',
      });
    // Only `decision` carries inner structure to validate; `terminal` is a leaf.
    if (node.kind === 'decision') validateDecision(node, index, ctx);
  });
  // Entry must resolve to a top-level node (which — once the check above passes — is a
  // decision or terminal).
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

/**
 * A decision's valid ports: node-level `error`/`abstain` plus, when `assembly` declares
 * them, one `route:<id>` per route and `plan:<id>` / `plan:<id>:success` /
 * `plan:<id>:error` per tool plan. When there is no assembly (or no routes) the decision
 * behaves like a group and also exposes composite `${questionId}:${port}` ports.
 */
function validDecisionPort(source: Extract<GraphNode, { kind: 'decision' }>, port: string): boolean {
  if (port === 'error' || port === 'abstain') return true;
  const assembly = source.assembly;
  if (assembly?.routes?.some((route) => `route:${route.id}` === port)) return true;
  if (assembly?.toolPlans?.some((plan) => port === `plan:${plan.id}` || port === `plan:${plan.id}:success` || port === `plan:${plan.id}:error`)) return true;
  // No routes → group-like composite ports keep the decision routable (migration path).
  if (!assembly?.routes || assembly.routes.length === 0) {
    const separator = port.indexOf(':');
    if (separator <= 0) return false;
    const questionId = port.slice(0, separator);
    const questionPort = port.slice(separator + 1);
    const question = source.questions.find((candidate) => candidate.id === questionId);
    return Boolean(question) && questionPorts(question as DecisionQuestion).includes(questionPort);
  }
  return false;
}

function validPort(source: GraphNode | undefined, port: string): boolean {
  if (!source) return true;
  if (source.kind === 'tool') return ['success', 'error'].includes(port);
  if (source.kind === 'terminal') return false;
  if (source.kind === 'group') return validGroupPort(source, port);
  if (source.kind === 'decision') return validDecisionPort(source, port);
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
  // Only a `decision` can have outgoing edges; a `terminal` is a leaf (validPort returns
  // false for it, surfaced as a `from`-field issue).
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
    maxSteps: z.number().int().min(1).max(4096),
    maxProviderCalls: z.number().int().min(1).max(4096),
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
// Decision Card v2 (Phase A) — the semantic subset of node kinds a persisted graph is
// ALLOWED to hold at the top level (decision|terminal). `DecisionGraphV1['nodes']` stays typed
// as the full `DecisionGraphNode[]` so the dormant runtime keeps compiling; the restriction is
// enforced at parse time by `validateNodes`. Use this type when constructing top-level nodes.
export type TopLevelDecisionGraphNode = z.infer<typeof TopLevelDecisionGraphNodeSchema>;
export type DecisionGraphEdge = z.infer<typeof DecisionGraphEdgeSchema>;
export type DecisionGraphGroupMember = z.infer<typeof memberQuestion>;

// Phase 1 — Decision node derived types.
export type DecisionGraphDecisionNode = Extract<DecisionGraphNode, { kind: 'decision' }>;
export type DecisionGraphQuestion = z.infer<typeof decisionQuestion>;
export type DecisionGraphAssembly = z.infer<typeof assembly>;
export type DecisionGraphToolPlan = z.infer<typeof toolPlan>;
export type DecisionGraphRoute = z.infer<typeof route>;
export type DecisionGraphToolRef = z.infer<typeof toolRef>;
export type DecisionGraphArgSource = z.infer<typeof argSource>;
export type DecisionGraphCondition = z.infer<typeof condition>;

/**
 * The per-question answer ports a decision question of the given type exposes (its
 * type's answer ports plus `error`/`abstain`). Composed with the question id to form the
 * `${questionId}:${port}` routing port when a decision has no assembly routes. Exported
 * so the router and UI reuse the exact per-type port logic the schema validates against.
 */
export function decisionQuestionPorts(question: DecisionGraphQuestion): string[] {
  return questionPorts(question);
}

/**
 * The per-member answer ports a group member of the given type exposes (its type's
 * answer ports plus `error`/`abstain`). The router and the UI compose these with the
 * member id to form the `${memberId}:${port}` routing port. Exported so both reuse
 * the exact same per-type port logic the schema validates against.
 */
export function groupMemberPorts(member: DecisionGraphGroupMember): string[] {
  return memberPorts(member);
}

/**
 * Phase 5 — PURE, data-preserving migration of a `group` node into an equivalent
 * `decision` node WITHOUT assembly. It does NOT touch persisted data: it takes one group
 * node and returns a new decision node, leaving the caller to decide whether/where to
 * persist. The conversion is a structural rename — each group member becomes a decision
 * question with the SAME `id` and the SAME per-type fields — because member and question
 * shapes are identical per kind (choice: prompt+options+sources; noul: prompt+threshold;
 * score: prompt+legend+ranges) and group choice members always carry empty `sources`
 * (enforced by `validateGroup`), so the copy is direct with no assembly to synthesize.
 *
 * Because member ids are preserved as question ids, and an assembly-less decision exposes
 * the SAME composite `${questionId}:${port}` ports a group exposes as `${memberId}:${port}`
 * (plus node-level `error`/`abstain`), EVERY existing edge leaving the group stays valid
 * and routes identically after swapping the node kind — no edge rewrite is required.
 *
 * Group-level presentational/ordering fields (`enabled`, `order`, `groupId`, `groupOrder`,
 * `prompt`) are carried over unchanged; the resulting node validates under
 * `DecisionGraphV1Schema` (a decision with 1..8 questions and no assembly).
 */
export function groupNodeToDecisionNode(group: Extract<DecisionGraphNode, { kind: 'group' }>): DecisionGraphDecisionNode {
  const questions: DecisionGraphQuestion[] = group.members.map((member) => {
    if (member.kind === 'noul')
      return {
        id: member.id,
        kind: 'noul',
        prompt: member.prompt,
        threshold: member.threshold,
      };
    if (member.kind === 'score')
      return {
        id: member.id,
        kind: 'score',
        prompt: member.prompt,
        legend: member.legend,
        ranges: member.ranges,
      };
    // A group choice member's `sources` is always empty (validateGroup), so a direct copy
    // yields a pure decision question with no dynamic candidates and no assembly needed.
    return {
      id: member.id,
      kind: 'choice',
      prompt: member.prompt,
      options: member.options,
      sources: member.sources,
    };
  });
  return {
    id: group.id,
    kind: 'decision',
    ...(group.prompt !== undefined ? { prompt: group.prompt } : {}),
    enabled: group.enabled,
    order: group.order,
    ...(group.groupId !== undefined ? { groupId: group.groupId } : {}),
    ...(group.groupOrder !== undefined ? { groupOrder: group.groupOrder } : {}),
    questions,
  };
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
