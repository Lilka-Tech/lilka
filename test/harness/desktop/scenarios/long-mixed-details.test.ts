import { expect, test } from 'bun:test';
import { assertMixedCanonical, awaitMixedDetailDetached, mixedAcpScenario, mixedHttpScenario, mixedWorkerText } from './long-mixed-details.mjs';

test('mixed contract uses actual direct leader tools and accepted submit terminal, exactly four HTTP calls', () => {
  const script = mixedHttpScenario();
  expect(script.turns).toHaveLength(4);
  const call = script.turns[0].chunks.map((chunk: any) => chunk.toolCall);
  expect(call.map((tool: any) => tool.name)).toEqual(['spawn_subagent', 'spawn_subagent']);
  expect(call.map((tool: any) => JSON.parse(tool.arguments))).toEqual([{ taskIndex: 0 }, { taskIndex: 1 }]);
  expect(script.turns[3].chunks[0].toolCall.name).toBe('submit_result');
  const scenario = mixedAcpScenario(
    {
      invocationId: 'positive',
      leaderTargetAgentId: 'leader',
      tasks: [
        { targetAgentId: 'worker0', prompt: 'zero' },
        { targetAgentId: 'worker1', prompt: 'one' },
      ],
    },
    { invocationId: 'negative', tasks: [{ targetAgentId: 'acp-only', prompt: 'forbidden' }] },
  );
  expect(scenario.turns[0].steps[0].expectedError).toEqual({ code: -32000, message: 'Invalid tool arguments' });
  expect(scenario.turns[1].steps[0].serverName).toBe('lilka-workspace');
  expect(scenario.turns[0].steps[0].schemaAssertion).toMatchObject({
    expectedValid: false,
    includedTargetIds: ['leader', 'worker0', 'worker1'],
    excludedTargetIds: ['acp-only'],
  });
  expect(scenario.turns[1].steps[0].schemaAssertion.expectedValid).toBe(true);
});
test('mixed independent canonical oracle rejects wrong owner, mutated full text and receipt run', () => {
  const ids = { parentId: 'p', projectId: 'project', leaderId: 'leader-target', workerIds: ['w0-target', 'w1-target'] };
  const snapshot = {
    conversations: [
      { id: 'p', projectId: 'project', parentConversationId: null },
      { id: 'leader', projectId: 'project', parentConversationId: 'p', targetId: 'leader-target' },
      ...[0, 1].map((index) => ({ id: `worker${index}`, projectId: 'project', parentConversationId: 'leader', targetId: `w${index}-target` })),
    ],
    messages: [0, 1].flatMap((index) => [
      {
        id: `u${index}`,
        conversationId: `worker${index}`,
        role: 'user',
        providerMetadata: JSON.stringify({ subagentDelivery: { executionStatus: 'completed', subagentId: `worker${index}`, generationRunId: `run${index}` } }),
      },
      {
        id: `a${index}`,
        conversationId: `worker${index}`,
        role: 'assistant',
        lifecycleStatus: 'completed',
        generationRunId: `run${index}`,
        content: JSON.stringify(mixedWorkerText(index)),
      },
    ]),
  };
  expect(assertMixedCanonical(snapshot, ids).workers).toHaveLength(2);
  for (const mutate of [
    (x: any) => (x.conversations[2].projectId = 'foreign'),
    (x: any) => (x.messages[1].content = '"truncated"'),
    (x: any) => (x.messages[1].generationRunId = 'different'),
  ]) {
    const bad = structuredClone(snapshot);
    mutate(bad);
    expect(() => assertMixedCanonical(bad, ids)).toThrow();
  }
});

test('detail close waits for native closed state and actual DOM detachment, rejecting hidden retention and abort', async () => {
  let closed = false,
    detached = false,
    reads = 0;
  const root = {
    getAttribute: async () => {
      reads++;
      if (reads === 2) closed = true;
      if (reads === 3) detached = true;
      return closed ? null : '';
    },
    locator: () => ({ count: async () => (detached ? 0 : 1) }),
  };
  expect(await awaitMixedDetailDetached(root, undefined, 1000)).toEqual({ closedReleased: true, releaseScope: 'DOM-unmount', physicalGcAsserted: false });
  expect(reads).toBeGreaterThanOrEqual(3);
  await expect(awaitMixedDetailDetached({ getAttribute: async () => null, locator: () => ({ count: async () => 1 }) }, undefined, 100)).rejects.toThrow(
    'RETAINED_AFTER_CLOSE',
  );
  const abort = new AbortController();
  abort.abort(new Error('STOP_CLOSE_WAIT'));
  await expect(awaitMixedDetailDetached(root, abort.signal)).rejects.toThrow('STOP_CLOSE_WAIT');
});
