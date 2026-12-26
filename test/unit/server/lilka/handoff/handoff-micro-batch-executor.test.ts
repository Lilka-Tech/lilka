import { describe, expect, it } from 'bun:test';
import { HandoffMicroBatchExecutorService } from '@/server/lilka/handoff/application/services/handoff-micro-batch-executor.service';
import { HandoffSafetyService } from '@/server/lilka/handoff/application/services/handoff-safety.service';
import type { DesktopControlPort } from '@/server/lilka/handoff/domain/contracts/desktop-control.port';
import type { HandoffOverlayTelemetry } from '@/shared/models/handoff.schema';

function createMockDesktop(calls: string[]): DesktopControlPort {
  return {
    listApps: async () => [],
    listWindows: async () => [],
    query: async () => [],
    getAppState: async () => ({ elements: [], rawText: '' }),
    click: async (params) => {
      calls.push(`click:${params.elementId ?? `${params.x},${params.y}`}`);
      return { ok: true };
    },
    performSecondaryAction: async () => {
      calls.push('secondary_click');
      return { ok: true };
    },
    scroll: async () => {
      calls.push('scroll');
      return { ok: true };
    },
    drag: async () => {
      calls.push('drag');
      return { ok: true };
    },
    typeText: async (params) => {
      calls.push(`type:${params.text}`);
      return { ok: true };
    },
    pressKey: async (params) => {
      calls.push(`key:${[...(params.modifiers ?? []), params.key].join('+')}`);
      return { ok: true };
    },
    setValue: async (params) => {
      calls.push(`set:${params.text}`);
      return { ok: true };
    },
    selectText: async () => ({ ok: true }),
    getManagedServerPid: () => null,
    probeHealth: async () => ({ ok: true, mode: 'managed_stdio', pid: null, appCount: 0, tools: [] }),
    dispose: async () => {},
  };
}

describe('HandoffMicroBatchExecutorService', () => {
  it('aborts remaining micro-batch immediately on human_interrupt AbortSignal', async () => {
    const calls: string[] = [];
    const desktop = createMockDesktop(calls);
    const executor = new HandoffMicroBatchExecutorService(new HandoffSafetyService());
    const controller = new AbortController();

    const result = await executor.executeBatch({
      sessionId: 'sess-abort',
      actions: [
        { kind: 'press_key', key: 'k', modifiers: ['command'] },
        { kind: 'type_text', text: 'engineering' },
        { kind: 'press_key', key: 'return' },
      ],
      desktop,
      policy: 'fast',
      protectedBundleIds: [],
      signal: controller.signal,
      onStepCompleted: (step) => {
        if (step.index === 0) controller.abort(new Error('mouse moved'));
      },
    });

    expect(result.aborted).toBe(true);
    expect(result.abortReason).toBe('human_interrupt');
    expect(calls).toEqual(['key:command+k']);
    expect(result.executedCount).toBe(1);
  });

  it('aborts remaining micro-batch when unexpected scene_diff exceeds threshold between steps', async () => {
    const calls: string[] = [];
    const desktop = createMockDesktop(calls);
    const executor = new HandoffMicroBatchExecutorService(new HandoffSafetyService());
    let sceneDiff = 0.02;

    const result = await executor.executeBatch({
      sessionId: 'sess-scene',
      actions: [
        { kind: 'click', elementId: 'el_1', x: 100, y: 100, label: 'Search' },
        { kind: 'type_text', text: 'should-not-run' },
      ],
      desktop,
      policy: 'fast',
      protectedBundleIds: [],
      getLatestSceneDiff: () => sceneDiff,
      sceneDiffAbortThreshold: 0.3,
      onStepCompleted: () => {
        sceneDiff = 0.62;
      },
    });

    expect(result.aborted).toBe(true);
    expect(result.abortReason).toBe('unexpected_scene_diff');
    expect(calls).toEqual(['click:el_1']);
  });

  it('emits guide_callout overlay telemetry for guide_highlight WITHOUT ever clicking desktop', async () => {
    const calls: string[] = [];
    const overlays: HandoffOverlayTelemetry[] = [];
    const desktop = createMockDesktop(calls);
    const executor = new HandoffMicroBatchExecutorService(new HandoffSafetyService());

    const result = await executor.executeBatch({
      sessionId: 'sess-guide',
      actions: [
        {
          kind: 'guide_highlight',
          label: 'Export button',
          box: { x: 400, y: 50, width: 90, height: 32, normalized: false },
        },
      ],
      desktop,
      policy: 'strict',
      protectedBundleIds: [],
      onOverlayTelemetry: (t) => overlays.push(t),
    });

    expect(result.aborted).toBe(false);
    expect(result.executedCount).toBe(1);
    expect(calls).toHaveLength(0);
    expect(overlays).toHaveLength(1);
    expect(overlays[0].kind).toBe('guide_callout');
    expect(overlays[0].tone).toBe('guide');
    expect(overlays[0].label).toBe('Export button');
  });
});
