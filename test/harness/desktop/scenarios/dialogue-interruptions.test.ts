// Independent interruption oracle golden and strict fixture contracts.
import { expect, test } from 'bun:test';
import {
  assertDialogueInterruption,
  captureDialogueResourcesBeforeAssert,
  detachDialogueForeground,
  dialogueInterruptionScript,
  dialogueInterruptionText,
  dialogueResourceDiagnosticSnapshot,
  restoreDialogueForeground,
} from './dialogue-interruptions.mjs';

function golden(lane = 'cancel') {
  const question = { questionId: 'question', runId: 'leader-run', parentId: 'parent', leaderId: 'leader', subagentId: 'worker' };
  const users = ['parent', 'leader', 'worker'].map((conversationId, index) => ({
    id: `user${index}`,
    role: 'user',
    conversationId,
    generationRunId: index ? 'leader-run' : 'root-run',
  }));
  const before = {
    question,
    dialogue: { questionId: 'question', runId: 'leader-run', subagentId: 'worker', payload: 'independent-provenance', state: 'pending', outcome: null },
    conversations: [
      { id: 'parent', targetId: 'rootagent' },
      { id: 'leader', parentConversationId: 'parent' },
      { id: 'worker', parentConversationId: 'leader' },
    ],
    grants: ['ask_parent', 'spawn_subagent', 'spawn_subagent_team', 'submit_result'].map((name) => ({ agentId: 'rootagent', toolId: name, name })),
    runs: [{ id: 'root-run', conversationId: 'parent', status: 'running' }],
    messages: users,
    admissions: [{ teamId: 'root-run', providerId: 'fixture', state: 'running' }],
  };
  for (const [index, id] of ['leader', 'worker'].entries())
    before.messages.push({
      id: `receipt${index}`,
      role: 'assistant',
      lifecycleStatus: 'completed',
      providerMetadata: JSON.stringify({
        subagentDeliveryReceipt: { receiptId: `receipt${index}`, generationRunId: `child-run${index}`, subagentId: id, executionStatus: 'processing' },
      }),
    });
  const after = structuredClone(before);
  after.admissions = [];
  after.dialogue.state = 'cancelled';
  after.dialogue.outcome = JSON.stringify({ status: 'cancelled', reason: lane === 'restart' ? 'interrupted_restart' : 'aborted' });
  after.runs[0].status = lane === 'restart' ? 'error' : 'cancelled';
  after.runs[0].errorCode = lane === 'restart' ? 'runtime_restart' : null;
  for (const row of after.messages.filter((m) => m.providerMetadata)) {
    const metadata = JSON.parse(row.providerMetadata);
    metadata.subagentDeliveryReceipt.executionStatus = 'cancelled';
    row.providerMetadata = JSON.stringify(metadata);
  }
  const events = ['parent-delegates', 'leader-delegates', 'worker-asks'].flatMap((turnId) => [
    { type: 'accepted', turnId },
    { type: 'completed', turnId },
  ]);
  events.push({ type: 'accepted', turnId: 'leader-answers' }, { type: 'cancelled', turnId: 'leader-answers' });
  return { lane, before, after, events };
}
test('A06 interruption oracle rejects replay, stuck receipts, changed owner/grants and retained leases', () => {
  for (const lane of ['cancel', 'restart']) expect(assertDialogueInterruption(golden(lane)).noRedispatch).toBe(true);
  const changes = [
    (v: any) => v.events.push({ type: 'accepted', turnId: 'worker-resumes' }),
    (v: any) => (v.after.dialogue.payload = 'foreign'),
    (v: any) => (v.after.dialogue.state = 'pending'),
    (v: any) => (v.after.messages[3].providerMetadata = JSON.stringify({ subagentDeliveryReceipt: { subagentId: 'leader', executionStatus: 'processing' } })),
    (v: any) => (v.after.runs[0].status = 'running'),
    (v: any) => (v.after.grants = []),
    (v: any) => v.after.admissions.push({ teamId: 'root-run', state: 'running' }),
    (v: any) => v.after.messages.push({ id: 'extra', role: 'user' }),
  ];
  for (const change of changes) {
    const value = golden();
    change(value);
    expect(() => assertDialogueInterruption(value)).toThrow();
  }
  const restart = golden('restart');
  restart.after.dialogue.outcome = JSON.stringify({ status: 'cancelled', reason: 'cancelled' });
  expect(() => assertDialogueInterruption(restart)).toThrow('RESTART_OUTCOME_REASON');
});
test('A06 strict scripts retain all seven real dialogue turns but hold active answer before completion', () => {
  const text = dialogueInterruptionText('cancel'),
    script = dialogueInterruptionScript(() => null, text);
  expect(script.turns).toHaveLength(7);
  const answer = script.turns.find((turn) => turn.id === 'leader-answers');
  expect(answer.expectedOutcome).toBe('cancelled');
  expect(answer.chunks[0].text).toContain('A06_ACTIVE_PARENT_PREFIX');
  expect(answer.chunks[1]).toEqual({ barrier: 'a06-active-parent-answer-held' });
  expect(dialogueInterruptionText('restart').question).not.toBe(text.question);
});
test('A06 strict loopback script accepts only first four requests and cancels the active answer without resume', async () => {
  const { startModelFixture } = await import('../fixtures/model-http/index');
  const { dialogueAnswerPrompt } = await import('./dialogue-team-quality-smoke.mjs');
  const text = dialogueInterruptionText('cancel'),
    record = { questionId: '20000000-0000-4000-8000-000000000001', subagentId: '20000000-0000-4000-8000-000000000002' };
  const scenario = dialogueInterruptionScript(() => record, text),
    fixture = await startModelFixture({ scenario });
  const abort = new AbortController();
  const request = (content: string, signal?: AbortSignal) =>
    fetch(fixture.baseUrl + '/chat/completions', {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'fixture-team-model',
        stream: true,
        messages: [{ role: 'user', content }],
        tools: [{ function: { name: 'execute_tool' } }],
      }),
    });
  try {
    for (const prompt of [text.prompt, scenario.turns[1].expect.lastUserMessage, text.task]) {
      const response = await request(prompt);
      expect(response.status).toBe(200);
      await response.text();
    }
    const pending = request(dialogueAnswerPrompt(record, text), abort.signal)
      .then((response) => response.text())
      .catch(() => undefined);
    await fixture.waitForEvent((event) => event.type === 'barrier' && event.detail === 'a06-active-parent-answer-held');
    abort.abort();
    await pending;
    await fixture.waitForEvent((event) => event.type === 'cancelled' && event.turnId === 'leader-answers');
    expect(fixture.events.filter((event) => event.type === 'accepted').map((event) => event.turnId)).toEqual([
      'parent-delegates',
      'leader-delegates',
      'worker-asks',
      'leader-answers',
    ]);
    expect(fixture.events.filter((event) => event.type === 'completed')).toHaveLength(3);
    expect(fixture.events.some((event) => event.type === 'unexpected')).toBe(false);
  } finally {
    abort.abort();
    await fixture.close();
  }
});

test('A06 records last raw metadata BEFORE strict retained-transport failure without capturing unknown content', async () => {
  const { transportDiagnosticsFixture, transportCounterFixture } = await import('./resource-diagnostics-fixture.mjs');
  const raw = {
    streams: Object.fromEntries(
      Object.entries({
        aggregate: 32,
        channels: 8,
        conversationLive: 4,
        journal: 4,
        replay: 16,
        runRetention: 32,
        dialogue: 8,
        contextSource: 32,
        transport: 16,
        acpRawReader: 16,
      }).map(([stage, mib]) => [
        stage,
        {
          usedBytes: stage === 'aggregate' ? 12544 : 0,
          peakBytes: stage === 'aggregate' ? 12544 : 0,
          maxBytes: mib * 1024 * 1024,
          ...(stage === 'dialogue' ? { liveScopes: 0, liveQuestions: 0 } : {}),
          ...(stage === 'transport' ? { ...transportCounterFixture(), usedBytes: 12544, peakBytes: 12544, owners: 2, activeResultOwners: 1 } : {}),
          ...(stage === 'channels' ? { payload: 'DO_NOT_CAPTURE' } : {}),
        },
      ]),
    ),
    ...transportDiagnosticsFixture(),
    storage: { status: 'available', logicalBytes: 2, logicalRows: 1, maxLogicalBytes: 256 * 1024 * 1024, maxLogicalRows: 1000000, physicalFileQuota: false },
    dialogueStorage: {
      status: 'available',
      logicalBytes: 128,
      logicalRows: 1,
      maxLogicalBytes: 64 * 1024 * 1024,
      maxLogicalRows: 100000,
      physicalFileQuota: false,
    },
    content: 'DO_NOT_CAPTURE',
  };
  const attempt: { rawGenerationDiagnostics?: unknown } = {},
    saved: unknown[] = [];
  await expect(
    captureDialogueResourcesBeforeAssert({
      read: async () => raw,
      save: async () => {
        saved.push(structuredClone(attempt));
      },
      attempt,
      phase: 'terminal-poll',
    }),
  ).rejects.toThrow('TRANSPORT_RESOURCES_NOT_SETTLED');
  expect(saved).toHaveLength(1);
  expect(saved[0]).toEqual({ rawGenerationDiagnostics: { phase: 'terminal-poll', value: dialogueResourceDiagnosticSnapshot(raw) } });
  expect(JSON.stringify(saved)).not.toContain('DO_NOT_CAPTURE');
  expect(JSON.stringify(saved).length).toBeLessThan(8192);
  const captured = dialogueResourceDiagnosticSnapshot(raw);
  expect(captured.streams.transport).toMatchObject({
    usedBytes: 12544,
    owners: 2,
    activeResultOwners: 1,
    connections: 1,
    liveConnectionMetadataBytes: 4096,
    queuedPackets: 0,
  });
  Object.assign(raw.streams.transport, { usedBytes: 8448, peakBytes: 12544, owners: 1, activeResultOwners: 0 });
  await expect(
    captureDialogueResourcesBeforeAssert({
      read: async () => raw,
      save: async () => {
        saved.push(structuredClone(attempt));
      },
      attempt,
      phase: 'post-quiescence',
    }),
  ).resolves.toBe(raw);
  expect(saved).toHaveLength(2);
  expect(saved[0]).not.toEqual(saved[1]);
  await expect(
    captureDialogueResourcesBeforeAssert({ read: async () => raw, save: async () => {}, attempt, phase: 'foreground-detached', requireNoConnections: true }),
  ).rejects.toThrow('A06_FOREGROUND_CONNECTION_RETAINED');
  const order: string[] = [],
    foregroundAttempt: any = {};
  let location = 'http://127.0.0.1:1234/#/projects/fixture/work?conversation=parent';
  const originalUrl = location;
  const page = {
    url: () => location,
    goto: async (url: string) => {
      order.push('goto:' + url);
      location = url;
    },
    getByRole: () => ({
      waitFor: async () => {
        order.push('composer-visible');
      },
    }),
  };
  const detached = await detachDialogueForeground({
    page,
    read: async () => {
      order.push('query:' + location);
      const value = structuredClone(raw);
      if (location === 'about:blank')
        Object.assign(value.streams.transport, { usedBytes: 4352, owners: 1, activeResultOwners: 0, connections: 0, liveConnectionMetadataBytes: 0 });
      else Object.assign(value.streams.transport, { usedBytes: 12544, owners: 2, activeResultOwners: 1 });
      return value;
    },
    save: async () => {
      order.push('save');
    },
    attempt: foregroundAttempt,
    signal: new AbortController().signal,
  });
  expect(detached.streams.transport.connections).toBe(0);
  expect(foregroundAttempt.foreground.mountedResources.streams.transport.usedBytes).toBe(12544);
  expect(foregroundAttempt.foreground.lastDetachedResources.streams.transport.usedBytes).toBe(4352);
  expect(foregroundAttempt.foreground.physicalGcAsserted).toBe(false);
  expect(order.indexOf('save')).toBeLessThan(order.indexOf('goto:about:blank'));
  expect(order.indexOf('query:about:blank')).toBeGreaterThan(order.indexOf('goto:about:blank'));
  await restoreDialogueForeground(page, originalUrl, new AbortController().signal);
  expect(location).toBe(originalUrl);
  expect(order.at(-1)).toBe('composer-visible');
  await expect(restoreDialogueForeground(page, 'about:blank', new AbortController().signal)).rejects.toThrow('A06_APP_RESTORE_URL_REQUIRED');
  const abort = new AbortController();
  let reads = 0;
  await expect(
    detachDialogueForeground({
      page: {
        url: () => location,
        goto: async () => {
          abort.abort(Error('ABORT_DETACH'));
        },
      },
      read: async () => {
        reads++;
        return raw;
      },
      save: async () => {},
      attempt: {},
      signal: abort.signal,
    }),
  ).rejects.toThrow('ABORT_DETACH');
  expect(reads).toBe(1);
});
