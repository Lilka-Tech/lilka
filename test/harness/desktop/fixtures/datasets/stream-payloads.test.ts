import { expect, test } from 'bun:test';
import { createStreamUiState, reduceStreamTextDelta } from '@/client/lilka/utils/stream-event-state';
import { createStreamUpdateScheduler } from '@/client/lilka/utils/stream-update-scheduler';
import { makeStreamPayloads, REASONING_GOLDENS } from './stream-payloads';

test('F19 current reducer preserves independent golden at every two-chunk boundary', () => {
  for (const golden of REASONING_GOLDENS)
    for (let split = 0; split <= golden.input.length; split++) {
      const state = createStreamUiState();
      reduceStreamTextDelta(state, golden.input.slice(0, split));
      reduceStreamTextDelta(state, golden.input.slice(split));
      expect(state.text).toBe(golden.expected);
    }
});
test('F19 payloads reproducible and final text matches oracle with/without reasoning', () => {
  expect(makeStreamPayloads({ events: 10 })).toEqual(makeStreamPayloads({ events: 10 }));
  for (const think of [false, true]) {
    const fixture = makeStreamPayloads({ events: 100, think });
    const state = createStreamUiState();
    if (fixture.prefix) reduceStreamTextDelta(state, fixture.prefix);
    for (let i = 0; i < fixture.events; i++) reduceStreamTextDelta(state, fixture.delta);
    expect(state.text).toBe(fixture.expected);
  }
});
test('actual scheduler bounds commits but eagerly evaluated caller preparation still runs per event', () => {
  let frame: FrameRequestCallback | undefined;
  let commits = 0;
  let preparations = 0;
  const scheduler = createStreamUpdateScheduler(() => commits++, {
    requestFrame: (cb) => ((frame = cb), 1),
    cancelFrame: () => {},
    setFallback: () => 1 as any,
    clearFallback: () => {},
  });
  const prepare = () => ++preparations;
  for (let i = 0; i < 10000; i++) scheduler.schedule(prepare());
  frame?.(0);
  expect(preparations).toBe(10000);
  expect(commits).toBe(1);
});
