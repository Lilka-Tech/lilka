import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { assertInlineJournalTopology, assertInlineRestartRecovery, INLINE_RESTART_PREFIX, inlineRestartScenario } from './inline-child-restart.mjs';

function evidence() {
  const ids = ['root', 'leader', 'worker'];
  const before = {
    ids,
    users: ids.map((conversationId, index) => ({ id: `u${index}`, conversationId, generationRunId: `g${index}` })),
    receipts: [0, 1].map((index) => ({
      id: `receipt-message-${index}`,
      conversationId: ids[index],
      receipt: {
        receiptId: `receipt-${index}`,
        sourceMessageId: `receipt-message-${index}`,
        messageId: `u${index + 1}`,
        generationRunId: `g${index + 1}`,
        executionStatus: 'processing',
        subagentId: ids[index + 1],
        conversationId: ids[index + 1],
        conversationMessage: { sourceConversationId: ids[index], targetConversationId: ids[index + 1] },
        text: '',
      },
    })),
    calls: ids.map((conversationId, index) => ({ id: `call-${index}`, executionId: `trace-${index}`, conversationId, status: 'streaming' })),
    traces: ids.map((conversationId, index) => ({
      id: `trace-${index}`,
      conversationId,
      generationRunId: `g${index}`,
      projectId: 'project',
      status: 'running',
    })),
  };
  const after = structuredClone(before);
  after.receipts.forEach((row) => {
    row.receipt.executionStatus = 'failed';
  });
  after.receipts[1].receipt.text = INLINE_RESTART_PREFIX;
  after.calls.forEach((row) => {
    row.status = 'abandoned';
  });
  after.traces.forEach((row) => {
    row.status = 'failed';
  });
  const body = JSON.stringify([{ partIndex: 0, type: 'text-delta', payload: { text: INLINE_RESTART_PREFIX } }]);
  const workerBefore = {
    runs: [],
    messages: [{ id: 'u2', role: 'user', generationRunId: 'g2', content: 'prompt' }],
    batches: [{ id: 'batch', modelCallId: 'call-2', partIndexStart: 0, partIndexEnd: 0, body, digest: createHash('sha256').update(body).digest('hex') }],
  };
  const workerAfter = structuredClone(workerBefore);
  workerAfter.messages.push({
    id: 'assistant',
    role: 'assistant',
    generationRunId: 'g2',
    lifecycleStatus: 'failed',
    content: JSON.stringify(INLINE_RESTART_PREFIX),
  });
  const events = ['parent-delegates', 'leader-delegates', 'worker-finishes'].map((turnId) => ({ type: 'accepted', turnId }));
  events.push({ type: 'cancelled', turnId: 'worker-finishes' });
  return { before, after, workerBefore, workerAfter, events };
}
test('restart fixture has exactly three HTTP requests and never releases a forbidden child tail', () => {
  const scenario = inlineRestartScenario();
  expect(scenario.turns.map((turn) => turn.id)).toEqual(['parent-delegates', 'leader-delegates', 'worker-finishes']);
  expect(scenario.turns[2].expectedOutcome).toBe('cancelled');
  expect(scenario.turns[2].chunks).toEqual([
    { text: INLINE_RESTART_PREFIX },
    { barrier: 'inline-child-restart-held' },
    { text: 'FORBIDDEN_INLINE_RESTART_TAIL' },
  ]);
});
test('restart oracle rejects owner changes, duplicated assistants, provisional content and redispatch', () => {
  expect(assertInlineRestartRecovery(evidence()).confirmedBytes).toBe(Buffer.byteLength(INLINE_RESTART_PREFIX));
  const mutations = [
    (value) => {
      value.after.ids[2] = 'foreign';
    },
    (value) => {
      value.after.users[2].generationRunId = 'foreign';
    },
    (value) => {
      value.after.receipts[0].receipt.receiptId = 'new';
    },
    (value) => {
      value.after.receipts[0].receipt.executionStatus = 'completed';
    },
    (value) => {
      value.after.calls.push({ id: 'new-provider-call', status: 'abandoned' });
    },
    (value) => {
      value.after.calls[2].status = 'streaming';
    },
    (value) => {
      value.after.calls[2].executionId = 'foreign';
    },
    (value) => {
      value.after.traces[2].status = 'running';
    },
    (value) => {
      value.after.traces[2].projectId = 'foreign';
    },
    (value) => {
      value.after.receipts[1].receipt.text = '';
    },
    (value) => {
      value.after.receipts[1].receipt.conversationMessage.targetConversationId = 'foreign';
    },
    (value) => {
      value.workerAfter.messages.push({ ...value.workerAfter.messages[1], id: 'duplicate' });
    },
    (value) => {
      value.workerAfter.messages[1].generationRunId = 'foreign';
    },
    (value) => {
      value.workerAfter.messages[1].content = '"provisional"';
    },
    (value) => {
      value.workerAfter.batches[0].id = 'rewritten';
    },
    (value) => {
      value.events.push({ type: 'accepted', turnId: 'worker-finishes' });
    },
  ];
  for (const mutate of mutations) {
    const value = evidence();
    mutate(value);
    expect(() => assertInlineRestartRecovery(value)).toThrow();
  }
});
test('every actor has its own trace and logical call, correlated to project and accepted user generation', () => {
  const { before } = evidence();
  assertInlineJournalTopology(before, 'project');
  for (const mutate of [
    (value) => {
      value.calls.pop();
    },
    (value) => {
      value.traces[2].generationRunId = 'foreign';
    },
    (value) => {
      value.calls[1].executionId = 'trace-0';
    },
    (value) => {
      value.traces[1].projectId = 'foreign';
    },
    (value) => {
      value.traces[2].status = 'failed';
    },
    (value) => {
      value.calls[2].status = 'prepared';
    },
  ]) {
    const value = structuredClone(before);
    mutate(value);
    expect(() => assertInlineJournalTopology(value, 'project')).toThrow();
  }
});
