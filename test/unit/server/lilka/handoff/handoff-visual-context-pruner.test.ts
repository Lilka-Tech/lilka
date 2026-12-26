import { describe, expect, it } from 'bun:test';
import type { HandoffTurnHistoryEntry } from '@/server/lilka/handoff/domain/contracts/handoff-cognition.port';
import { pruneVisualContext } from '@/server/lilka/handoff/domain/engine/handoff-visual-context-pruner';

describe('HandoffVisualContextPruner', () => {
  it('retains AT MOST 2 most recent screenshots and compacts older steps into 1-line summaries', () => {
    const history: HandoffTurnHistoryEntry[] = [1, 2, 3, 4, 5].map((step) => ({
      step,
      userPrompt: step === 1 ? 'Open Settings and toggle dark mode' : undefined,
      actionSummary: `click("Step ${step}")`,
      resultSummary: 'ok',
      sceneDiff: step * 0.1,
      frameJpegBase64: `BASE64_FRAME_${step}`,
      timestampMs: 1_000 * step,
    }));

    const pruned = pruneVisualContext(history);
    expect(pruned.retainedScreenshotCount).toBe(2);
    expect(pruned.droppedScreenshotCount).toBe(3);

    const retainedFrames = pruned.compactedHistory.filter((entry) => Boolean(entry.frameJpegBase64)).map((entry) => entry.frameJpegBase64);
    expect(retainedFrames).toEqual(['BASE64_FRAME_4', 'BASE64_FRAME_5']);

    expect(pruned.compactedHistory[0].frameJpegBase64).toBeNull();
    expect(pruned.compactedHistory[1].frameJpegBase64).toBeNull();
    expect(pruned.compactedHistory[2].frameJpegBase64).toBeNull();

    expect(pruned.summaries).toHaveLength(5);
    expect(pruned.summaries[0]).toContain('[step 1]');
    expect(pruned.summaries[0]).toContain('scene_diff=0.10');
    expect(pruned.summaryBlock).toContain('Chronological action history:');
  });

  it('enforces the hard ceiling of 2 screenshots even if caller requests more', () => {
    const history: HandoffTurnHistoryEntry[] = [1, 2, 3, 4].map((step) => ({
      step,
      actionSummary: `step_${step}`,
      frameJpegBase64: `FRAME_${step}`,
      timestampMs: step,
    }));

    const pruned = pruneVisualContext(history, { maxScreenshots: 10 });
    expect(pruned.retainedScreenshotCount).toBe(2);
    expect(pruned.droppedScreenshotCount).toBe(2);
  });

  it('handles sparse visual turns without losing chronological summaries', () => {
    const history: HandoffTurnHistoryEntry[] = [
      { step: 1, actionSummary: 'query("Save")', resultSummary: 'found 2', frameJpegBase64: 'F1', timestampMs: 1 },
      { step: 2, actionSummary: 'click("Save")', resultSummary: 'ok', frameJpegBase64: null, timestampMs: 2 },
      { step: 3, actionSummary: 'wait_settle', resultSummary: 'settled', frameJpegBase64: 'F3', timestampMs: 3 },
      { step: 4, actionSummary: 'press_key(return)', resultSummary: 'ok', frameJpegBase64: 'F4', timestampMs: 4 },
    ];

    const pruned = pruneVisualContext(history);
    expect(pruned.retainedScreenshotCount).toBe(2);
    expect(pruned.droppedScreenshotCount).toBe(1);
    expect(pruned.compactedHistory[0].frameJpegBase64).toBeNull();
    expect(pruned.compactedHistory[2].frameJpegBase64).toBe('F3');
    expect(pruned.compactedHistory[3].frameJpegBase64).toBe('F4');
  });
});
