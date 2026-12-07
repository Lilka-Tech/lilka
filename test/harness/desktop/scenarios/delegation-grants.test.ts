import { expect, test } from 'bun:test';
import { validateAcpScenario } from '../fixtures/acp/scenario.mjs';
import {
  assertDelegationGrantCanonical,
  awaitCompletedDelegationReceipts,
  delegationAcpScript,
  delegationGrantCases,
  delegationHttpScript,
  GRANT_TEXT,
} from './delegation-grants.mjs';

test('SC16 real MCP scripted grant/revoke requires exact error, public target identities and concurrent worker prerequisites', () => {
  const args = {
      invocationId: '00000000-0000-4000-8000-000000000001',
      leaderTargetAgentId: 'leader',
      objective: GRANT_TEXT.objective,
      tasks: [{ targetAgentId: 'worker', prompt: 'task' }],
    },
    scenario = delegationAcpScript([
      { prompt: 'revoked', barrier: 'safe-point', args, error: 'Invalid tool arguments' },
      { prompt: 'valid', args },
    ]);
  expect(() => validateAcpScenario(scenario)).not.toThrow();
  expect(scenario.turns[0].steps[1].expectedError).toEqual({ code: -32000, message: 'Invalid tool arguments' });
  expect(scenario.turns[1].steps[0].expectedJson.invocationId).toBe(args.invocationId);
  const http = delegationHttpScript();
  expect(http.turns).toHaveLength(4);
  expect(http.turns.at(-1)?.match.after).toEqual(['worker-0', 'worker-1']);
});
test('SC16 independent durable oracle rejects foreign owner, missing concurrent update and receipt mismatches', () => {
  const input = { parentId: 'p', projectId: 'project', leaderId: 'leader', workerIds: ['zero', 'one'] },
    snapshot = {
      normalizedWorkers: GRANT_TEXT.results.map((text, index) => ({
        workerIndex: index,
        revision: 2,
        worker: { targetAgentId: input.workerIds[index], state: 'completed', result: { executionStatus: 'completed', text } },
      })),
      conversations: [
        { id: 'p', projectId: 'project' },
        { id: 'l', parentConversationId: 'p', targetId: 'leader', projectId: 'project' },
        ...['zero', 'one'].map((targetId, index) => ({ id: `w${index}`, parentConversationId: 'l', targetId, projectId: 'project' })),
      ],
      messages: [
        { id: 'lf', conversationId: 'l', role: 'assistant', content: GRANT_TEXT.final, lifecycleStatus: 'completed' },
        {
          id: 'receipt-card',
          conversationId: 'l',
          role: 'assistant',
          content: 'Receipt presentation',
          lifecycleStatus: 'completed',
          providerMetadata: JSON.stringify({ subagentDeliveryReceipt: { receiptId: 'receipt0' } }),
        },
        ...GRANT_TEXT.results.flatMap((content, index) => [
          { id: `a${index}`, conversationId: `w${index}`, role: 'assistant', content, lifecycleStatus: 'completed', generationRunId: `run${index}` },
          {
            id: `u${index}`,
            conversationId: `w${index}`,
            role: 'user',
            providerMetadata: JSON.stringify({
              subagentDelivery: { receiptId: `receipt${index}`, subagentId: `w${index}`, generationRunId: `run${index}`, executionStatus: 'completed' },
            }),
          },
        ]),
      ],
    };
  expect(assertDelegationGrantCanonical(snapshot, input).workers).toHaveLength(2);
  for (const mutate of [
    (value: typeof snapshot) => {
      value.normalizedWorkers[1].worker.result.text = 'LOST_CONCURRENT_RESULT';
    },
    (value: typeof snapshot) => {
      value.conversations[2].projectId = 'foreign';
    },
    (value: typeof snapshot) => {
      value.messages.splice(4, 2);
    },
    (value: typeof snapshot) => {
      value.messages[3].providerMetadata = '{}';
    },
  ]) {
    const invalid = structuredClone(snapshot);
    mutate(invalid);
    expect(() => assertDelegationGrantCanonical(invalid, input)).toThrow();
  }
});

test('public receipt waiter survives leader persisted before invocation settlement and requires exact terminal inactive owner', async () => {
  const input = { projectId: 'project', callerId: 'caller' },
    states = [
      { id: 'stable', state: 'running', active: true },
      { id: 'stable', state: 'completed', active: true },
      { id: 'stable', state: 'completed', active: false },
    ];
  let calls = 0;
  const client = {
    acpRouter: {
      queryDelegationReceipts: {
        query: async (scope: typeof input) => {
          expect(scope).toEqual(input);
          return { items: [states[Math.min(calls++, 2)]], nextCursor: null };
        },
      },
    },
  };
  const result = await awaitCompletedDelegationReceipts(client, input, undefined, 1000);
  expect(calls).toBe(3);
  expect(result.items[0]).toEqual(states[2]);
  for (const page of [
    { items: [states[2], states[2]], nextCursor: null },
    { items: [{ ...states[2], state: 'failed' }], nextCursor: null },
    { items: [states[2]], nextCursor: 'more' },
  ]) {
    const wrong = { acpRouter: { queryDelegationReceipts: { query: async () => page } } };
    await expect(awaitCompletedDelegationReceipts(wrong, input, undefined, 60)).rejects.toThrow('NOT_COMPLETED_OR_SETTLED');
  }
});

test('schema-level target denial and one-worker revocation cannot partially dispatch a two-worker team', async () => {
  const cases = delegationGrantCases('leader', ['worker0', 'worker1'], 'acp-only'),
    script = delegationAcpScript(cases);
  expect(() => validateAcpScenario(script)).not.toThrow();
  expect(cases[1].allowedAfterRevoke).toEqual(['leader', 'worker0']);
  expect(cases[1].args.tasks.map((task) => task.targetAgentId)).toEqual(['worker0', 'worker1']);
  expect(cases[1].schemaAssertion.validArguments.tasks.map((task) => task.targetAgentId)).toEqual(['worker0']);
  const { assertMcpSchema } = await import('../fixtures/acp/mcp-call.mjs');
  const { acpNativeDelegationSchemas } = await import('@/server/shared/types/acp-native-delegation');
  for (let i = 0; i < 3; i++) {
    const targets = i === 1 ? ['leader', 'worker0'] : ['leader', 'worker0', 'worker1'];
    const step = script.turns[i].steps.find((step) => step.type === 'mcp-call');
    expect(assertMcpSchema({ inputSchema: acpNativeDelegationSchemas(targets).team }, step)).toMatchObject({
      type: 'mcp-schema-validated',
      positiveControlValid: true,
      argsValid: i === 2,
    });
    if (i < 2) expect(step.expectedError).toEqual({ code: -32000, message: 'Invalid tool arguments' });
  }
  expect(() => assertMcpSchema({ inputSchema: acpNativeDelegationSchemas(['leader', 'worker0', 'worker1']).team }, script.turns[1].steps[1])).toThrow(
    'EXCLUDED_TARGET_EXPOSED',
  );
});
