import { expect, test } from 'bun:test';
import { isSubagentToolAvailable } from '@/server/shared/types/message-generation.type';
import { runLocalCampaign } from './local-campaigns.mjs';
import {
  assertTeamBoundarySnapshot,
  assertUnavailableWorkerWrapper,
  teamBoundaryScript,
  teamBoundaryToolDiagnostic,
  UNAVAILABLE_WORKER_WRAPPER,
} from './team-boundaries.mjs';

test('SC13 scripts reject unsupported variants and forbid fourth depth/provider fallback', () => {
  expect(() => teamBoundaryScript('unknown')).toThrow('VARIANT_INVALID');
  const depth = teamBoundaryScript('depth-limit');
  expect(depth.turns.map((turn) => turn.id)).toEqual(['root-spawn', 'one-spawn', 'two-denied-spawn', 'two-final', 'one-final', 'root-final']);
  expect(depth.turns.some((turn) => turn.expect.lastUserMessage === 'FORBIDDEN_DEPTH_THREE')).toBe(false);
  expect(JSON.parse(depth.turns[0].chunks[0].toolCall.arguments).name).toBe('spawn_subagent_team');
  expect(depth.turns[1].expect.lastUserMessage).toBe('## Objective\nBOUNDARY_DEPTH_ONE\n\n## Suggested Tasks\n1. BOUNDARY_DEPTH_TWO');
  expect(() => depth.turns[3].expect.validate({ messages: [{ role: 'tool', content: UNAVAILABLE_WORKER_WRAPPER }] })).not.toThrow();
  const unavailable = teamBoundaryScript('leader-unavailable');
  expect(unavailable.turns.length).toBe(3);
  expect(unavailable.turns[1].error.status).toBe(401);
  expect(unavailable.turns[2].match.after).toEqual(['root-delegates']);
  expect(() => unavailable.turns[2].expect.validate({ messages: [{ role: 'tool', content: { error: 'BOUNDARY_LEADER_UNAVAILABLE' } }] })).not.toThrow();
  expect(() => unavailable.turns[2].expect.validate({ messages: [{ role: 'tool', content: 'unrelated' }] })).toThrow('TOOL_RESULT_MISSING');
});
test('SC13 exact maxDepth policy isolates depth from role; packaged worker denial is combined policy', () => {
  expect(isSubagentToolAvailable('spawn_subagent', { currentDepth: 2, maxDepth: 3, subagentRole: 'team-leader' })).toBe(false);
  expect(isSubagentToolAvailable('spawn_subagent', { currentDepth: 2, maxDepth: 4, subagentRole: 'team-leader' })).toBe(true);
  expect(isSubagentToolAvailable('spawn_subagent', { currentDepth: 1, maxDepth: 3, subagentRole: 'team-leader' })).toBe(true);
  expect(isSubagentToolAvailable('spawn_subagent', { currentDepth: 1, maxDepth: 3, subagentRole: 'worker' })).toBe(false);
  expect(isSubagentToolAvailable('spawn_subagent_team', { currentDepth: 0, maxDepth: 3 })).toBe(true);
  expect(isSubagentToolAvailable('spawn_subagent', { currentDepth: 0, maxDepth: 3 })).toBe(false);
});
const snapshot = () => {
  const conversations = [
    { id: 'root', projectId: 'p', parentConversationId: null },
    { id: 'one', projectId: 'p', parentConversationId: 'root' },
    { id: 'two', projectId: 'p', parentConversationId: 'one' },
  ];
  const canonical = conversations.map((c) => ({
    id: `a-${c.id}`,
    conversationId: c.id,
    role: 'assistant',
    actorUserId: 'owner',
    lifecycleStatus: 'completed',
    generationRunId: `r-${c.id}`,
    executionId: `e-${c.id}`,
    modelCallId: `c-${c.id}`,
    content: c.id === 'root' ? 'BOUNDARY_depth-limit_FINAL' : c.id === 'one' ? 'BOUNDARY_DEPTH_ONE_FINAL' : 'BOUNDARY_DEPTH_TWO_FINAL',
  }));
  const users = conversations.map((c) => ({
    id: `u-${c.id}`,
    conversationId: c.id,
    role: 'user',
    actorUserId: 'owner',
    generationRunId: `r-${c.id}`,
    lifecycleStatus: 'completed',
    content: `task-${c.id}`,
    providerMetadata: null as string | null,
  }));
  const cards = conversations.slice(1).map((c) => {
    const receipt = {
      receiptId: `r-${c.id}`,
      messageId: `u-${c.id}`,
      sourceMessageId: `card-${c.id}`,
      generationRunId: `r-${c.id}`,
      subagentId: c.id,
      conversationId: c.id,
      deliveryStatus: 'received',
      executionStatus: 'completed',
      text: canonical.find((row) => row.conversationId === c.id)!.content,
      conversationMessage: { sourceConversationId: c.parentConversationId, targetConversationId: c.id, message: `task-${c.id}` },
    };
    users.find((row) => row.conversationId === c.id)!.providerMetadata = JSON.stringify({ subagentDelivery: receipt });
    return {
      id: `card-${c.id}`,
      conversationId: c.parentConversationId,
      role: 'assistant',
      actorUserId: 'owner',
      lifecycleStatus: 'completed',
      content: '',
      generationRunId: null,
      executionId: null,
      modelCallId: null,
      contextExcluded: 1,
      contextExclusionReason: 'subagent_delivery_receipt',
      providerMetadata: JSON.stringify({ subagentDeliveryReceipt: receipt }),
    };
  });
  return {
    projectId: 'p',
    parentId: 'root',
    conversations,
    messages: [...users, ...cards, ...canonical],
    traces: conversations.map((c) => ({
      id: `e-${c.id}`,
      conversationId: c.id,
      generationRunId: `r-${c.id}`,
      projectId: 'p',
      principalId: 'owner',
      status: 'completed',
    })),
    calls: conversations.map((c) => ({ id: `c-${c.id}`, executionId: `e-${c.id}`, status: 'completed' })),
    runs: [{ id: 'r-root', conversationId: 'root', status: 'completed' }],
  };
};
test('SC13 topology/canonical oracle rejects extra depth, foreign project and failed child', () => {
  expect(assertTeamBoundarySnapshot(snapshot(), 'depth-limit').status).toBe('passed');
  const extra = snapshot();
  extra.conversations.push({ id: 'three', projectId: 'p', parentConversationId: 'two' });
  expect(() => assertTeamBoundarySnapshot(extra, 'depth-limit')).toThrow('TOPOLOGY');
  const foreign = snapshot();
  foreign.conversations[2].projectId = 'foreign';
  expect(() => assertTeamBoundarySnapshot(foreign, 'depth-limit')).toThrow('FOREIGN_PROJECT');
  const failed = snapshot();
  failed.traces[1].status = 'failed';
  expect(() => assertTeamBoundarySnapshot(failed, 'depth-limit')).toThrow('CHILD_TRACE');
  const provisional = snapshot();
  provisional.messages.find((row) => row.id === 'a-root')!.lifecycleStatus = 'failed';
  expect(() => assertTeamBoundarySnapshot(provisional, 'depth-limit')).toThrow('ROOT_CANONICAL');
});
test('SC13 registry invokes dedicated team driver, never a substitute family', async () => {
  let invoked = 0;
  const result = await runLocalCampaign(
    {},
    () => {},
    { campaign: 'team-boundaries' },
    {
      loadTeams: async () => ({
        verifyTeamBoundaries: async () => {
          invoked++;
          return { status: 'passed' };
        },
      }),
      loadAcp: async () => {
        throw Error('WRONG_ACP_FAMILY');
      },
      loadFrontend: async () => {
        throw Error('WRONG_FRONTEND_FAMILY');
      },
    },
  );
  expect(invoked).toBe(1);
  expect(result.status).toBe('passed');
});

test('boundary failure captures bounded exact tool-result evidence without accepting a different denial', () => {
  let failure: any;
  const script = teamBoundaryScript('depth-limit', {
    onValidationFailure: (value) => {
      failure = value;
    },
  });
  const request = { messages: [{ role: 'tool', content: { error: 'ACTUAL_DIFFERENT_DENIAL' } }] };
  expect(() => script.turns[3].expect.validate(request)).toThrow('UNAVAILABLE_WRAPPER_RESULT');
  expect(failure.items[0].text).toContain('ACTUAL_DIFFERENT_DENIAL');
  expect(failure.expected).toBe(UNAVAILABLE_WORKER_WRAPPER);
  const bounded = teamBoundaryToolDiagnostic({ messages: Array.from({ length: 10 }, () => ({ role: 'tool', content: { error: 'x'.repeat(20000) } })) });
  expect(bounded.toolMessages).toBe(10);
  expect(bounded.items).toHaveLength(8);
  expect(bounded.items[0].text.length).toBe(4096);
  expect(bounded.items[0].clipped).toBe(true);
  expect(bounded.items[0].bytes).toBeGreaterThan(20000);
});

test('SDK unavailable wrapper is exact and predispatch; forged receipt cards never hide extra canonicals', () => {
  expect(assertUnavailableWorkerWrapper({ messages: [{ role: 'tool', content: UNAVAILABLE_WORKER_WRAPPER }] })).toEqual({
    boundary: 'sdk-unavailable-wrapper',
    toolDispatches: 0,
  });
  for (const request of [
    { tools: [{ type: 'function', function: { name: 'execute_tool' } }], messages: [{ role: 'tool', content: UNAVAILABLE_WORKER_WRAPPER }] },
    { messages: [{ role: 'tool', content: UNAVAILABLE_WORKER_WRAPPER + ' extra' }] },
    { messages: [{ role: 'tool', content: 'Permission denied for tool "spawn_subagent"' }] },
  ])
    expect(() => assertUnavailableWorkerWrapper(request)).toThrow();
  const mutations = [
    (s: any) => s.messages.push({ ...s.messages.find((m: any) => m.id === 'a-root'), id: 'duplicate' }),
    (s: any) => {
      const m = s.messages.find((m: any) => m.id === 'card-one');
      const meta = JSON.parse(m.providerMetadata);
      meta.subagentDeliveryReceipt.sourceMessageId = 'forged';
      m.providerMetadata = JSON.stringify(meta);
    },
    (s: any) => (s.messages.find((m: any) => m.id === 'card-one').actorUserId = 'foreign'),
    (s: any) => (s.messages.find((m: any) => m.id === 'a-two').lifecycleStatus = 'processing'),
    (s: any) => (s.calls[2].executionId = 'foreign'),
  ];
  for (const mutate of mutations) {
    const bad = snapshot();
    mutate(bad);
    expect(() => assertTeamBoundarySnapshot(bad, 'depth-limit')).toThrow();
  }
});
