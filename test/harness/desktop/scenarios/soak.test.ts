import { expect, test } from 'bun:test';
import { startModelFixture } from '../fixtures/model-http/index';
import {
  assertSoakCompletion,
  assertSoakFixturePrefix,
  assertSoakIdleState,
  createSoakFixtureCleanup,
  createSoakPlan,
  restoreSoakConversationScope,
  soakCheckpointIdentity,
} from './soak.mjs';

test('checkpoint callback receives the minute identity needed by the real team fixture', () => {
  for (const checkpoint of createSoakPlan(60).checkpoints)
    expect(soakCheckpointIdentity(checkpoint)).toEqual({ name: checkpoint.name, minute: checkpoint.minute, scheduledOffsetMs: checkpoint.offsetMs });
  for (const wrong of [
    { name: 'SC32-10min', offsetMs: 600000 },
    { minute: 10, name: 'SC32-30min', offsetMs: 600000 },
    { minute: 30, name: 'SC32-30min', offsetMs: 1 },
  ])
    expect(() => soakCheckpointIdentity(wrong)).toThrow('IDENTITY_INVALID');
});
test('SC32 plan enforces real 10/30/60 minute durations, named checkpoints and unique strict turns', () => {
  for (const minutes of [10, 30, 60]) {
    const plan = createSoakPlan(minutes);
    expect(plan.durationMs).toBe(minutes * 60000);
    expect(plan.cycles).toHaveLength(minutes);
    expect(plan.expectedRequests).toBe(minutes * 2);
    expect(plan.checkpoints.map((row) => row.name)).toEqual([10, 30, 60].filter((value) => value <= minutes).map((value) => `SC32-${value}min`));
    expect(new Set(plan.cycles.flatMap((row) => row.turns.map((turn) => turn.prompt))).size).toBe(minutes * 2);
    expect(plan.cycles.at(-1)!.scheduledOffsetMs).toBe((minutes - 1) * 60000);
  }
  for (const minutes of [0, 1, 5, 11, 31, 61, NaN]) expect(() => createSoakPlan(minutes)).toThrow('SC32_DURATION');
});
test('SC32 strict fixture prefix rejects skipped, repeated, out-of-order and error requests', () => {
  const good = [
    { type: 'accepted', turnId: 'soak-1-1' },
    { type: 'completed', turnId: 'soak-1-1' },
    { type: 'accepted', turnId: 'soak-1-2' },
    { type: 'completed', turnId: 'soak-1-2' },
  ];
  expect(assertSoakFixturePrefix(good, 1)).toEqual({ accepted: 2, completed: 2, unexpected: 0 });
  expect(() => assertSoakFixturePrefix(good.slice(0, 3), 1)).toThrow();
  expect(() => assertSoakFixturePrefix([...good, good[0]], 1)).toThrow();
  expect(() => assertSoakFixturePrefix([...good, { type: 'unexpected' }], 1)).toThrow();
  expect(() => assertSoakFixturePrefix([...good].reverse(), 1)).toThrow();
});
test('SC32 generated turns use real strict loopback HTTP transport without running the timed UI soak', async () => {
  const plan = createSoakPlan(10),
    turns = plan.cycles[0].turns;
  const fixture = await startModelFixture({
    scenario: {
      id: 'SC32-plan-contract-only',
      turns: turns.map((turn) => ({
        id: turn.id,
        expect: { model: 'fixture-model', lastUserMessage: turn.prompt, stream: true },
        chunks: [{ text: turn.expected }],
      })),
    },
  });
  try {
    for (const turn of turns) {
      const response = await fetch(fixture.baseUrl + '/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'fixture-model', messages: [{ role: 'user', content: turn.prompt }], stream: true }),
      });
      expect(response.status).toBe(200);
      expect(await response.text()).toContain(turn.expected);
    }
    fixture.assertComplete();
    expect(assertSoakFixturePrefix(fixture.events, 1)).toMatchObject({ accepted: 2, completed: 2 });
  } finally {
    await fixture.close();
  }
});

test('SC32 abort cleanup and finally await one real close completion, including abort-before-attach', async () => {
  const abort = new AbortController();
  const cleanup = createSoakFixtureCleanup(abort.signal);
  let release!: () => void,
    calls = 0,
    closed = false;
  cleanup.attach({
    close: async () => {
      calls++;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      closed = true;
    },
  });
  abort.abort(Error('deadline'));
  await Promise.resolve();
  let settled = false;
  const final = cleanup.close().then(() => {
    settled = true;
  });
  await Promise.resolve();
  expect(settled).toBe(false);
  expect(calls).toBe(1);
  release();
  await final;
  expect(closed).toBe(true);
  cleanup.detach();
  const early = new AbortController();
  early.abort();
  const late = createSoakFixtureCleanup(early.signal);
  let lateClosed = 0;
  late.attach({
    close: async () => {
      lateClosed++;
    },
  });
  await late.close();
  expect(lateClosed).toBe(1);
  late.detach();
});
test('SC32 idle guard rejects unexpected request immediately and completion refuses aborted/short/missing checkpoints', () => {
  expect(() => assertSoakIdleState([{ type: 'unexpected' }], 0)).toThrow('PROTOCOL');
  const plan = createSoakPlan(60),
    manifest = { completedCycles: 60, checkpoints: plan.checkpoints };
  expect(() => assertSoakCompletion(plan, manifest, 3600000)).not.toThrow();
  expect(() => assertSoakCompletion(plan, manifest, 3599999)).toThrow('DURATION');
  expect(() => assertSoakCompletion(plan, { ...manifest, checkpoints: plan.checkpoints.slice(1) }, 3600000)).toThrow('COVERAGE');
  const abort = new AbortController();
  abort.abort(Error('outer deadline'));
  expect(() => assertSoakCompletion(plan, manifest, 3600000, abort.signal)).toThrow('outer deadline');
});

test('SC32 supplemental ACP/team navigation is restored to exact main scope before editor or next cycle', async () => {
  const calls: string[] = [];
  let hash = '#/projects/ACP/work?conversation=ACP';
  const page: any = {
    evaluate: async (_fn: any, route: string) => {
      hash = route;
      calls.push('navigate:' + route);
    },
    waitForFunction: async (_fn: any, route: string) => {
      expect(hash).toBe(route);
      calls.push('route-ready');
    },
    getByRole: (role: string) => ({
      waitFor: async () => {
        expect(role).toBe('textbox');
        calls.push('composer-ready');
      },
    }),
    locator: (selector: string) => ({
      first: () => ({
        waitFor: async () => {
          expect(selector).toContain('data-view="files"');
          calls.push('files-ready');
        },
      }),
    }),
  };
  await restoreSoakConversationScope(page, { projectId: 'MAIN', conversationId: 'CONVERSATION' }, new AbortController().signal);
  expect(calls).toEqual(['navigate:#/projects/MAIN/work?conversation=CONVERSATION', 'route-ready', 'composer-ready', 'files-ready']);
  hash = '#/projects/TEAM/work?task=other';
  await restoreSoakConversationScope(page, { projectId: 'MAIN', conversationId: 'CONVERSATION' });
  expect(hash).toBe('#/projects/MAIN/work?conversation=CONVERSATION');
  const abort = new AbortController();
  abort.abort(Error('STOP'));
  const previous = calls.length;
  await expect(restoreSoakConversationScope(page, { projectId: 'MAIN', conversationId: 'CONVERSATION' }, abort.signal)).rejects.toThrow('STOP');
  expect(calls).toHaveLength(previous);
});
