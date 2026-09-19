import { describe, expect, test } from 'bun:test';
import { DecisionCandidateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/decision-candidate-builder.service';
import {
  DECISION_DOMAIN_KNOWLEDGE_GATE,
  DECISION_DOMAIN_MEMORY_ROUTING,
  DECISION_DOMAIN_SUBAGENT_ROUTING,
  DECISION_DOMAIN_TOOL_ARGS_CLOSED,
  DECISION_DOMAIN_WORKFLOW_TRANSITION,
  MEMORY_ACTION_IGNORE,
  MEMORY_ACTION_MERGE,
  MEMORY_ACTION_SEARCH,
  MEMORY_ACTION_STORE,
  MEMORY_ACTION_UPDATE,
  ROUTING_ACTION_DONE,
  ROUTING_ACTION_INVOKE_TOOL,
  ROUTING_ACTION_SYSTEM_2,
  type RuntimeStateSnapshot,
  WORKFLOW_TRANSITION_ASK_HUMAN,
  WORKFLOW_TRANSITION_CONTINUE,
  WORKFLOW_TRANSITION_DONE,
  WORKFLOW_TRANSITION_SYSTEM_2,
} from '@/server/lilka/cognitive-runtime/domain/types/decision.types';

const baseState = (): RuntimeStateSnapshot => ({
  stateVersion: 'state-v1',
  goal: 'read auth service',
  availableTools: [
    { name: 'read_file', description: 'Read a file' },
    { name: 'grep', description: 'Search code' },
  ],
  permissions: { toolUseMode: 'direct', toolPermissionCount: 2 },
});

describe('DecisionCandidateBuilderService', () => {
  const builder = new DecisionCandidateBuilderService();

  test('builds tool routing space from authorized tools only', () => {
    const space = builder.buildToolRoutingSpace(baseState());
    const routing = space.questions.find((item) => item.id === 'routing_action');
    const tools = space.questions.find((item) => item.id === 'tool_choice');

    expect(routing?.options.map((item) => item.id)).toEqual([ROUTING_ACTION_INVOKE_TOOL, ROUTING_ACTION_SYSTEM_2, ROUTING_ACTION_DONE]);
    expect(tools?.options.map((item) => item.id)).toEqual(['tool:read_file', 'tool:grep']);
    expect(space.candidateSetVersion).toMatch(/^[a-f0-9]{16}$/);
  });

  test('tool_choice question is speculative and conditioned on INVOKE_TOOL', () => {
    const space = builder.buildToolRoutingSpace(baseState());
    const tools = space.questions.find((item) => item.id === 'tool_choice');

    expect(tools?.speculative).toBe(true);
    expect(tools?.parentQuestionId).toBe('routing_action');
    expect(tools?.parentOptionId).toBe(ROUTING_ACTION_INVOKE_TOOL);
  });

  test('always includes SYSTEM_2 escalation candidate in routing_action options', () => {
    const space = builder.buildToolRoutingSpace(baseState());
    const routing = space.questions.find((item) => item.id === 'routing_action');

    expect(routing?.options.map((item) => item.id)).toContain(ROUTING_ACTION_SYSTEM_2);
  });

  test('candidateSetVersion is deterministic for the same state', () => {
    const state = baseState();
    const first = builder.buildToolRoutingSpace(state);
    const second = builder.buildToolRoutingSpace(state);

    expect(first.candidateSetVersion).toBe(second.candidateSetVersion);
  });

  test('candidateSetVersion changes when available tools change', () => {
    const first = builder.buildToolRoutingSpace(baseState());
    const second = builder.buildToolRoutingSpace({
      ...baseState(),
      availableTools: [{ name: 'read_file', description: 'Read a file' }],
    });

    expect(first.candidateSetVersion).not.toBe(second.candidateSetVersion);
  });

  test('closed args space includes only enum parameters', () => {
    const space = builder.buildClosedArgsSpace(
      {
        ...baseState(),
        toolArgumentSchemas: {
          grep: {
            type: 'object',
            properties: {
              directory: { type: 'string', enum: ['src', 'test'] },
              query: { type: 'string' },
            },
          },
        },
      },
      'grep',
    );

    expect(space.domain).toBe(DECISION_DOMAIN_TOOL_ARGS_CLOSED);
    expect(space.questions.map((item) => item.id)).toEqual(['arg:directory']);
    expect(space.questions[0]?.options.some((item) => item.id === 'value:src')).toBe(true);
  });

  test('closed args space falls back to escalation-only when tool has no closed parameters', () => {
    const space = builder.buildClosedArgsSpace(
      {
        ...baseState(),
        toolArgumentSchemas: {
          grep: {
            type: 'object',
            properties: {
              query: { type: 'string' },
            },
          },
        },
      },
      'grep',
    );

    expect(space.questions).toEqual([
      {
        id: 'closed_args',
        instruction: 'No closed parameters for selected tool',
        kind: 'choice',
        options: [{ id: ROUTING_ACTION_SYSTEM_2, label: 'Escalate to generative model', kind: 'escalation' }],
      },
    ]);
  });

  test('subagent routing uses only available agents', () => {
    const space = builder.build(DECISION_DOMAIN_SUBAGENT_ROUTING, {
      ...baseState(),
      availableAgents: [{ agentId: 'sub-1' as never, name: 'Reviewer' }],
    });
    const choice = space.questions.find((item) => item.id === 'subagent_choice');
    expect(choice?.options.map((item) => item.id)).toEqual(['agent:sub-1', ROUTING_ACTION_SYSTEM_2]);
  });

  test('subagent routing with no agents offers SYSTEM_2 only', () => {
    const space = builder.buildSubagentRoutingSpace(baseState());
    const choice = space.questions.find((item) => item.id === 'subagent_choice');
    expect(choice?.options.map((item) => item.id)).toEqual([ROUTING_ACTION_SYSTEM_2]);
  });

  test('memory routing excludes unauthorized scopes', () => {
    const space = builder.build(DECISION_DOMAIN_MEMORY_ROUTING, {
      ...baseState(),
      memoryCandidates: [
        { scope: 'PROJECT', authorized: true },
        { scope: 'USER', authorized: false },
      ],
    });
    const scope = space.questions.find((item) => item.id === 'memory_scope');
    expect(scope?.options.map((item) => item.id)).toEqual(['scope:PROJECT', ROUTING_ACTION_SYSTEM_2]);
  });

  test('memory routing exposes operations explicitly supplied by an authorized scope', () => {
    const space = builder.buildMemoryRoutingSpace({
      ...baseState(),
      memoryCandidates: [{ scope: 'PROJECT', authorized: true, actions: ['SEARCH', 'STORE', 'UPDATE', 'MERGE'] }],
    });
    const action = space.questions.find((item) => item.id === 'memory_action');

    expect(action?.options.map((item) => item.id)).toEqual([
      MEMORY_ACTION_SEARCH,
      MEMORY_ACTION_STORE,
      MEMORY_ACTION_UPDATE,
      MEMORY_ACTION_MERGE,
      MEMORY_ACTION_IGNORE,
      ROUTING_ACTION_SYSTEM_2,
    ]);
  });

  test('knowledge gate lists chunk candidates', () => {
    const space = builder.build(DECISION_DOMAIN_KNOWLEDGE_GATE, {
      ...baseState(),
      knowledgeCandidates: [
        { chunkId: 'c1' as never, score: 0.9, sourceTitle: 'Doc A' },
        { chunkId: 'c2' as never, score: 0.8, sourceTitle: 'Doc B' },
      ],
    });
    expect(space.questions.map((question) => ({ id: question.id, candidates: question.options.map((item) => item.id) }))).toEqual([
      { id: 'knowledge_chunk:c1', candidates: ['chunk:c1', MEMORY_ACTION_IGNORE, ROUTING_ACTION_SYSTEM_2] },
      { id: 'knowledge_chunk:c2', candidates: ['chunk:c2', MEMORY_ACTION_IGNORE, ROUTING_ACTION_SYSTEM_2] },
    ]);
  });

  test('knowledge gate with zero chunks offers escalation only', () => {
    const space = builder.buildKnowledgeGateSpace(baseState());
    expect(space.questions[0]?.options.map((item) => item.id)).toEqual([ROUTING_ACTION_SYSTEM_2]);
  });

  test('workflow transition maps allowed next steps', () => {
    const space = builder.build(DECISION_DOMAIN_WORKFLOW_TRANSITION, {
      ...baseState(),
      workflowTransitions: [
        { kind: 'CONTINUE', targetStepId: 'step-b', label: 'Go to B' },
        { kind: 'CONTINUE', targetStepId: 'step-c', label: 'Go to C' },
      ],
    });
    const transition = space.questions[0];
    expect(transition?.options.some((item) => item.id === 'step:step-b')).toBe(true);
    expect(transition?.options.some((item) => item.id === 'step:step-c')).toBe(true);
    expect(transition?.options.some((item) => item.id === ROUTING_ACTION_SYSTEM_2)).toBe(true);
  });

  test('workflow transition exposes only runtime-supplied actions and SYSTEM_2 escalation', () => {
    const space = builder.buildWorkflowTransitionSpace({
      ...baseState(),
      workflowTransitions: [
        { kind: WORKFLOW_TRANSITION_ASK_HUMAN, label: 'Ask human' },
        { kind: WORKFLOW_TRANSITION_CONTINUE, label: 'Continue' },
        { kind: WORKFLOW_TRANSITION_DONE, label: 'Done' },
      ],
    });
    const transition = space.questions[0];

    expect(transition?.options.map((item) => item.id)).toEqual([
      WORKFLOW_TRANSITION_ASK_HUMAN,
      WORKFLOW_TRANSITION_CONTINUE,
      WORKFLOW_TRANSITION_DONE,
      WORKFLOW_TRANSITION_SYSTEM_2,
    ]);
  });
});

test('closed composite delegation is offered exclusively through DELEGATE, not generic tool choice', () => {
  const space = new DecisionCandidateBuilderService().buildToolRoutingSpace({
    ...baseState(),
    availableTools: [{ name: 'cognitive_delegate', description: 'Execute selected advisors', selectionPath: 'delegation' }],
    availableAgents: [{ agentId: 'child' as never, name: 'Child' }],
  });
  expect(space.questions.find((q) => q.id === 'routing_action')?.options.map((o) => o.id)).toContain('DELEGATE');
  expect(space.questions.find((q) => q.id === 'tool_choice')).toBeUndefined();
});

test('a legacy custom tool named cognitive_delegate remains a normal tool when no dedicated selection path is offered', () => {
  const space = new DecisionCandidateBuilderService().buildToolRoutingSpace({
    ...baseState(),
    availableTools: [{ name: 'cognitive_delegate', description: 'Existing custom tool' }],
  });
  expect(space.questions.find((question) => question.id === 'tool_choice')?.options.map((option) => option.id)).toEqual(['tool:cognitive_delegate']);
});
