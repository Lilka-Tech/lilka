import { describe, expect, it, mock } from 'bun:test';
import { classifyApp } from '@/server/lilka/tools/outbound/tools/system/computer-use/input/app-detection';
import type { InputStrategy } from '@/server/lilka/tools/outbound/tools/system/computer-use/input/input.strategy';
import { TargetedMacStrategy } from '@/server/lilka/tools/outbound/tools/system/computer-use/input/targeted-mac.strategy';
import type { ComputerUseNative } from '@/server/lilka/tools/outbound/tools/system/computer-use/native/mac-input.loader';

const nativeStub = (overrides: Partial<ComputerUseNative> = {}): ComputerUseNative => ({
  ping: () => 'x',
  isAvailable: () => true,
  postClickToPid: mock(() => {}),
  postMoveToPid: mock(() => {}),
  postDragToPid: mock(() => {}),
  postKeyToPid: mock(() => {}),
  postTextToPid: mock(() => {}),
  mappedKeyNames: () => [],
  axIsTrusted: () => true,
  getAxElements: () => '{"snapshotId":1,"elements":[]}',
  axPerformAction: mock(() => {}),
  axSetValue: mock(() => {}),
  releaseSnapshot: mock(() => {}),
  axSnapshotCount: () => 0,
  ...overrides,
});

const fallbackStub = () => {
  const calls: string[] = [];
  const strategy: InputStrategy = {
    click: async () => {
      calls.push('click');
      return { mode: 'foreground-global' };
    },
    move: async () => {
      calls.push('move');
      return { mode: 'foreground-global' };
    },
    drag: async () => {
      calls.push('drag');
      return { mode: 'foreground-global' };
    },
    type: async () => {
      calls.push('type');
      return { mode: 'foreground-global' };
    },
    key: async () => {
      calls.push('key');
      return { mode: 'foreground-global' };
    },
  };
  return { strategy, calls };
};

describe('classifyApp', () => {
  it('flags Chromium/Electron/canvas apps as coordinate-unsafe', () => {
    expect(classifyApp('Google Chrome').coordinateUnsafe).toBe(true);
    expect(classifyApp('Visual Studio Code').coordinateUnsafe).toBe(true);
    expect(classifyApp('Slack').coordinateUnsafe).toBe(true);
    expect(classifyApp('Blender').coordinateUnsafe).toBe(true);
  });
  it('treats system/AppKit apps and unknown/empty as safe', () => {
    expect(classifyApp('Calculator').coordinateUnsafe).toBe(false);
    expect(classifyApp('Finder').coordinateUnsafe).toBe(false);
    expect(classifyApp(undefined).coordinateUnsafe).toBe(false);
    expect(classifyApp('').coordinateUnsafe).toBe(false);
  });
});

describe('TargetedMacStrategy cascade', () => {
  it('click with an AX target uses axPerformAction -> background-ax', async () => {
    const axPerformAction = mock(() => {});
    const native = nativeStub({ axPerformAction });
    const fb = fallbackStub();
    const strat = new TargetedMacStrategy(native, fb.strategy, () => 1234);
    const r = await strat.click({ x: 1, y: 2 }, { appName: 'Notes', snapshotId: 5, elementId: 3 });
    expect(axPerformAction).toHaveBeenCalledWith(5, 3, 'AXPress');
    expect(r.mode).toBe('background-ax');
    expect(fb.calls).toEqual([]);
  });

  it('click on a coordinate-safe app with a resolvable PID uses postClickToPid -> background-cg', async () => {
    const postClickToPid = mock(() => {});
    const native = nativeStub({ postClickToPid });
    const fb = fallbackStub();
    const strat = new TargetedMacStrategy(native, fb.strategy, () => 999);
    const r = await strat.click({ x: 10, y: 20, button: 'right', clickCount: 2 }, { appName: 'Calculator' });
    expect(postClickToPid).toHaveBeenCalledWith(999, 10, 20, 'right', 2);
    expect(r.mode).toBe('background-cg');
    expect(fb.calls).toEqual([]);
  });

  it('click on a coordinate-unsafe app (Electron) degrades to the global fallback', async () => {
    const postClickToPid = mock(() => {});
    const native = nativeStub({ postClickToPid });
    const fb = fallbackStub();
    const strat = new TargetedMacStrategy(native, fb.strategy, () => 555);
    const r = await strat.click({ x: 1, y: 1 }, { appName: 'Slack' });
    expect(postClickToPid).not.toHaveBeenCalled();
    expect(r.mode).toBe('foreground-fallback');
    expect(fb.calls).toEqual(['click']);
  });

  it('click with no resolvable PID degrades to the global fallback', async () => {
    const native = nativeStub();
    const fb = fallbackStub();
    const strat = new TargetedMacStrategy(native, fb.strategy, () => null);
    const r = await strat.click({ x: 1, y: 1 }, { appName: 'Calculator' });
    expect(r.mode).toBe('foreground-fallback');
    expect(fb.calls).toEqual(['click']);
  });

  it('a failing native click degrades to the global fallback and reports the reason', async () => {
    const postClickToPid = mock(() => {
      throw new Error('Accessibility permission not granted');
    });
    const native = nativeStub({ postClickToPid });
    const fb = fallbackStub();
    const strat = new TargetedMacStrategy(native, fb.strategy, () => 42);
    const r = await strat.click({ x: 1, y: 1 }, { appName: 'Calculator' });
    expect(r.mode).toBe('foreground-fallback');
    expect(r.detail).toContain('Accessibility');
    expect(fb.calls).toEqual(['click']);
  });

  it('a stale AX ref falls through to the coordinate path', async () => {
    const axPerformAction = mock(() => {
      throw new Error('Element is stale');
    });
    const postClickToPid = mock(() => {});
    const native = nativeStub({ axPerformAction, postClickToPid });
    const fb = fallbackStub();
    const strat = new TargetedMacStrategy(native, fb.strategy, () => 7);
    const r = await strat.click({ x: 3, y: 4 }, { appName: 'Calculator', snapshotId: 1, elementId: 0 });
    expect(axPerformAction).toHaveBeenCalled();
    expect(postClickToPid).toHaveBeenCalledWith(7, 3, 4, 'left', 1);
    expect(r.mode).toBe('background-cg');
  });

  it('key posting uses CGEvent even on coordinate-unsafe apps (no global keystroke filter)', async () => {
    const postKeyToPid = mock(() => {});
    const native = nativeStub({ postKeyToPid });
    const fb = fallbackStub();
    const strat = new TargetedMacStrategy(native, fb.strategy, () => 88);
    const r = await strat.key({ key: 'c', modifiers: ['command'] }, { appName: 'Google Chrome' });
    expect(postKeyToPid).toHaveBeenCalledWith(88, 'c', ['command']);
    expect(r.mode).toBe('background-cg');
    expect(fb.calls).toEqual([]);
  });

  it('type with an AX text target uses axSetValue -> background-ax', async () => {
    const axSetValue = mock(() => {});
    const native = nativeStub({ axSetValue });
    const fb = fallbackStub();
    const strat = new TargetedMacStrategy(native, fb.strategy, () => 1);
    const r = await strat.type('hello', { appName: 'Notes', snapshotId: 2, elementId: 9 });
    expect(axSetValue).toHaveBeenCalledWith(2, 9, 'hello');
    expect(r.mode).toBe('background-ax');
  });

  it('logs each decision via the injected logger', async () => {
    const events: Array<{ action: string; mode: string }> = [];
    const native = nativeStub();
    const fb = fallbackStub();
    const strat = new TargetedMacStrategy(
      native,
      fb.strategy,
      () => 1,
      (e) => events.push(e),
    );
    await strat.click({ x: 1, y: 1 }, { appName: 'Calculator' });
    expect(events.some((e) => e.action === 'click' && e.mode === 'background-cg')).toBe(true);
  });
});
