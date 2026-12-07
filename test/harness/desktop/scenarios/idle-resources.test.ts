import { expect, test } from 'bun:test';
import { compareResourceWindow, disconnectIdleFixture, normalizeIdleObservation, validateIdleNativeWindow, verifyIdleResources } from './idle-resources.mjs';

const observation = (cpu: number, startTime = 'a') => ({
  status: 'available',
  processes: [{ pid: 1, startTime, cpuSeconds: cpu, rssBytes: 1024, physicalFootprintBytes: 512 }],
  physicalFootprint: { status: 'available' },
});
test('idle resource window has real one-core CPU units, identity checks and explicit unavailable metrics', () => {
  const result = compareResourceWindow(observation(1), observation(3), 25000);
  expect(result.meanCpuOneCorePercent).toBe(8);
  expect(result.cpuSecondsLowerBound).toBe(2);
  expect(result.endSummedPhysicalFootprintBytes).toBe(512);
  expect(result.allIdentitiesStable).toBe(true);
  const reused = compareResourceWindow(observation(1), observation(3, 'b'), 25000);
  expect(reused.matchedProcesses).toBe(0);
  expect(reused.allIdentitiesStable).toBe(false);
  expect(compareResourceWindow({ status: 'error' }, observation(3), 1).status).toBe('unavailable');
  expect(compareResourceWindow({ status: 'available', processes: [{ pid: 1, cpuSeconds: 1, rssBytes: 1 }] }, observation(3), 1).status).toBe('unavailable');
  expect(() => compareResourceWindow(observation(1), observation(3), 0)).toThrow('IDLE_INVALID');
  expect(() => compareResourceWindow(observation(3), observation(1), 1000)).toThrow('COUNTER_REGRESSED');
});

test('idle durations are bounded integers and diagnostic defaults remain unchanged', () => {
  expect(normalizeIdleObservation()).toEqual({ visibleMs: 30000, hiddenMs: 15000, restoreMs: 0 });
  for (const value of [0, -1, 1.5, NaN, Infinity, 120001]) expect(() => normalizeIdleObservation({ visibleMs: value })).toThrow('DURATION');
  expect(() => normalizeIdleObservation({ restoreMs: -1 })).toThrow('DURATION');
  expect(() => normalizeIdleObservation({ unknown: 1 })).toThrow('OPTION');
  for (const value of [null, [], 'bad']) expect(() => normalizeIdleObservation(value)).toThrow('OPTION');
});
function idleFixture(minimizeSupported = true) {
  let visibility = 'visible',
    cpu = 0;
  const actions: string[] = [],
    listeners = new Map();
  const cdp = {
    send: async (method: string, params: any) => {
      actions.push(method + (params?.bounds ? ':' + params.bounds.windowState : ''));
      if (method === 'Browser.getWindowForTarget') {
        if (!minimizeSupported) throw Error('unsupported');
        return { windowId: 1 };
      }
      if (method === 'Browser.setWindowBounds') visibility = params.bounds.windowState === 'minimized' ? 'hidden' : 'visible';
      if (method === 'Performance.getMetrics') return { metrics: [{ name: 'JSHeapUsedSize', value: 128 }] };
      return {};
    },
    detach: async () => {
      actions.push('detach');
    },
  };
  const page = {
    on: (name: string, listener: any) => listeners.set(name, listener),
    off: (name: string) => listeners.delete(name),
    context: () => ({ newCDPSession: async () => cdp }),
    bringToFront: async () => {
      actions.push('front');
      visibility = 'visible';
    },
    evaluate: async (fn: Function) => {
      const source = fn.toString();
      if (source.includes('location.hash')) return;
      if (source.includes('canvases')) return { canvases: 0, animations: 0 };
      if (source.includes('viewport')) return { visibilityState: visibility, viewport: { width: 800, height: 600, devicePixelRatio: 2 } };
      return visibility;
    },
  };
  return {
    actions,
    listeners,
    context: {
      page,
      client: {},
      signal: new AbortController().signal,
      mark: (phase: string) => actions.push(phase),
      observeResources: async () => observation((cpu += 0.001)),
    },
  };
}
test('real restore lifecycle measures a separate window after native normal and foreground; cleanup detaches', async () => {
  const fixture = idleFixture();
  const report = await verifyIdleResources(fixture.context, { visibleMs: 1, hiddenMs: 1, restoreMs: 1 });
  expect(report.status).toBe('passed');
  expect(report.configured).toEqual({ visibleMs: 1, hiddenMs: 1, restoreMs: 1 });
  for (const key of ['visible', 'hidden', 'restored']) {
    expect(report[key].elapsedMs).toBeGreaterThanOrEqual(1);
    expect(report[key].displayBefore.viewport.devicePixelRatio).toBe(2);
  }
  expect(report.hidden.displayBefore.visibilityState).toBe('hidden');
  expect(report.restored.displayAfter.visibilityState).toBe('visible');
  const start = fixture.actions.indexOf('idle-restored-observation-start');
  expect(start).toBeGreaterThan(fixture.actions.indexOf('front'));
  expect(start).toBeGreaterThan(fixture.actions.indexOf('Browser.setWindowBounds:normal'));
  expect(fixture.actions.at(-1)).toBe('detach');
  expect(fixture.listeners.size).toBe(0);
}, 10000);
test('missing native minimize makes hidden and restoration unavailable, never passed', async () => {
  const fixture = idleFixture(false);
  const report = await verifyIdleResources(fixture.context, { visibleMs: 1, hiddenMs: 1, restoreMs: 1 });
  expect(report.status).toBe('unavailable');
  expect(report.hidden.status).toBe('unavailable');
  expect(report.restored.status).toBe('unavailable');
  expect(fixture.actions).not.toContain('idle-restored-observation-start');
  expect(fixture.listeners.size).toBe(0);
}, 10000);

const nativeSnapshot = (minimized = false) => ({
  windowId: 7,
  nativeMinimized: minimized,
  isVisible: !minimized,
  isFocused: !minimized,
  pid: 99,
  ownership: { pid: 99, startTime: 'owned-start', execPath: '/private/owned/Electron', scope: 'owned-electron-main-node-inspector' },
});
test('owned native minimize proves hidden window even with DOM visible, while invalid ownership never passes', async () => {
  const fixture = idleFixture(false);
  let minimized = false;
  fixture.context.windowController = {
    minimize: async () => {
      minimized = true;
      fixture.actions.push('native-minimize');
      return nativeSnapshot(true);
    },
    restore: async () => {
      minimized = false;
      fixture.actions.push('native-restore');
      return nativeSnapshot();
    },
    snapshot: async () => nativeSnapshot(minimized),
  };
  const report = await verifyIdleResources(fixture.context, { visibleMs: 1, hiddenMs: 1, restoreMs: 1 });
  expect(report.status).toBe('passed');
  expect(report.hidden.visibilityState).toBe('visible');
  expect(report.hidden.visibilityEvidence).toBe('owned-native-minimized');
  expect(report.hidden.nativeAfter.nativeMinimized).toBe(true);
  expect(report.restored.nativeAfter.nativeMinimized).toBe(false);
  expect(fixture.actions).not.toContain('Browser.getWindowForTarget');
  expect(() => validateIdleNativeWindow({ ...nativeSnapshot(), ownership: { pid: 100 } })).toThrow('OWNERSHIP');
  expect(() => validateIdleNativeWindow({ ...nativeSnapshot(), windowId: 8 }, nativeSnapshot())).toThrow('IDENTITY_CHANGED');
}, 10000);
test('idle explicitly disconnects only completed fixture then proves process exit, with before/after identities', async () => {
  let stopped = false;
  const sequence: string[] = [];
  const fixture = {
    owned: new Map([[2, 'fixture-start']]),
    assertScriptComplete: () => sequence.push('complete'),
    stop: async () => {
      sequence.push('stop');
      stopped = true;
    },
  };
  const context = {
    signal: new AbortController().signal,
    observeResources: async () => ({
      ...observation(1),
      processes: [...observation(1).processes, ...(stopped ? [] : [{ pid: 2, startTime: 'fixture-start' }])],
    }),
  };
  const proof = await disconnectIdleFixture(context, fixture);
  expect(sequence).toEqual(['complete', 'stop']);
  expect(proof.before).toHaveLength(2);
  expect(proof.after).toHaveLength(1);
  expect(proof.exited.remaining).toBe(0);
  expect(proof.providerPoolLiveMeasurement).toBe(false);
  await expect(
    disconnectIdleFixture(context, {
      ...fixture,
      stop: async () => {
        throw Error('CONTROL_STOP_FAILED');
      },
    }),
  ).rejects.toThrow('CONTROL_STOP_FAILED');
  await expect(disconnectIdleFixture(context, { ...fixture, owned: new Map() })).rejects.toThrow('OWNERSHIP_REQUIRED');
});

test('DOM visible never approves a native hidden window before or after the visible interval', async () => {
  for (const hiddenAt of ['before', 'after']) {
    const fixture = idleFixture(false);
    let snapshots = 0;
    fixture.context.windowController = {
      snapshot: async () => nativeSnapshot(hiddenAt === 'before' || ++snapshots === 2),
      restore: async () => nativeSnapshot(),
      minimize: async () => {
        throw Error('MUST_NOT_MINIMIZE');
      },
    };
    await expect(verifyIdleResources(fixture.context, { visibleMs: 1, hiddenMs: 1, restoreMs: 1 })).rejects.toThrow('IDLE_VISIBLE_NATIVE_WINDOW_NOT_VISIBLE');
    expect(fixture.actions).not.toContain('idle-hidden-observation-start');
    expect(fixture.listeners.size).toBe(0);
    expect(fixture.actions.at(-1)).toBe('detach');
  }
}, 10000);
