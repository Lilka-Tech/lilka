import { describe, expect, test } from 'bun:test';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';

describe('StreamIdlePauseTracker', () => {
  test('pauses while nested client requests are active', async () => {
    const tracker = new StreamIdlePauseTracker();
    const runId = 'run-1';
    expect(tracker.isPaused(runId)).toBe(false);
    await tracker.runPaused(runId, 'client-request', async () => {
      expect(tracker.isPaused(runId)).toBe(true);
      await tracker.runPaused(runId, 'client-request', async () => {
        expect(tracker.isPaused(runId)).toBe(true);
      });
      expect(tracker.isPaused(runId)).toBe(true);
    });
    expect(tracker.isPaused(runId)).toBe(false);
  });

  test('tracks in-flight tools until finished', () => {
    const tracker = new StreamIdlePauseTracker();
    const runId = 'run-2';
    tracker.markToolStarted(runId, 'tool-1');
    tracker.markToolStarted(runId, 'tool-2');
    expect(tracker.isPaused(runId)).toBe(true);
    tracker.markToolFinished(runId, 'tool-1');
    expect(tracker.isPaused(runId)).toBe(true);
    tracker.markToolFinished(runId, 'tool-2');
    expect(tracker.isPaused(runId)).toBe(false);
  });

  test('clear resets all pause state', () => {
    const tracker = new StreamIdlePauseTracker();
    const runId = 'run-3';
    tracker.enter(runId);
    tracker.markToolStarted(runId, 'tool-1');
    tracker.clear(runId);
    expect(tracker.isPaused(runId)).toBe(false);
  });

  test('clearInFlightTools keeps depth-based pause intact', () => {
    const tracker = new StreamIdlePauseTracker();
    const runId = 'run-4';
    tracker.enter(runId);
    tracker.markToolStarted(runId, 'tool-1');
    tracker.clearInFlightTools(runId);
    expect(tracker.isPaused(runId)).toBe(true);
    tracker.exit(runId);
    expect(tracker.isPaused(runId)).toBe(false);
  });

  test('observeStreamChunk pauses on tool-call and resumes on tool-result or tool-error', () => {
    const tracker = new StreamIdlePauseTracker();
    const runId = 'run-5';
    tracker.observeStreamChunk(runId, { type: 'text-delta' });
    expect(tracker.isPaused(runId)).toBe(false);
    tracker.observeStreamChunk(runId, { type: 'tool-call', toolCallId: 'call-1' });
    tracker.observeStreamChunk(runId, { type: 'tool-call', toolCallId: 'call-2' });
    expect(tracker.isPaused(runId)).toBe(true);
    tracker.observeStreamChunk(runId, { type: 'tool-result', toolCallId: 'call-1' });
    expect(tracker.isPaused(runId)).toBe(true);
    tracker.observeStreamChunk(runId, { type: 'tool-error', toolCallId: 'call-2' });
    expect(tracker.isPaused(runId)).toBe(false);
  });
});
