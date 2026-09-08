import { describe, expect, it } from 'bun:test';
import { parseAxSnapshot, resolveAxElement } from '@/server/lilka/tools/outbound/tools/system/computer-use/native/ax-snapshot';
import { loadComputerUseNative } from '@/server/lilka/tools/outbound/tools/system/computer-use/native/mac-input.loader';

const SAMPLE = JSON.stringify({
  snapshotId: 7,
  elements: [
    { elementId: 0, role: 'AXWindow', name: 'Main' },
    { elementId: 1, role: 'AXButton', name: 'Save', bounds: { x: 10, y: 20, width: 100, height: 30 } },
    { elementId: 2, role: 'AXStaticText', name: 'Save your work' },
    { elementId: 3, role: 'AXTextField', value: 'hello' },
  ],
});

describe('parseAxSnapshot', () => {
  it('normalizes raw AX roles and derives actionable', () => {
    const snap = parseAxSnapshot(SAMPLE);
    expect(snap).not.toBeNull();
    expect(snap!.snapshotId).toBe(7);
    const byId = Object.fromEntries(snap!.elements.map((e) => [e.elementId, e]));
    expect(byId[0].role).toBe('window');
    expect(byId[0].actionable).toBe(false);
    expect(byId[1].role).toBe('button');
    expect(byId[1].actionable).toBe(true);
    expect(byId[1].bounds).toEqual({ x: 10, y: 20, width: 100, height: 30 });
    expect(byId[2].role).toBe('text');
    expect(byId[3].role).toBe('textfield');
    expect(byId[3].actionable).toBe(true);
  });

  it('returns null for malformed JSON', () => {
    expect(parseAxSnapshot('{not json')).toBeNull();
    expect(parseAxSnapshot('{}')).toBeNull();
    expect(parseAxSnapshot(JSON.stringify({ snapshotId: 'x', elements: [] }))).toBeNull();
  });
});

describe('resolveAxElement', () => {
  const snap = parseAxSnapshot(SAMPLE)!;
  it('prefers an exact actionable match', () => {
    const el = resolveAxElement(snap, 'Save');
    expect(el?.elementId).toBe(1);
    expect(el?.role).toBe('button');
  });
  it('falls back to substring matches', () => {
    const el = resolveAxElement(snap, 'hello');
    expect(el?.elementId).toBe(3);
  });
  it('returns null when nothing matches or query is empty', () => {
    expect(resolveAxElement(snap, 'nonexistent')).toBeNull();
    expect(resolveAxElement(snap, '  ')).toBeNull();
  });
});

// Real-addon integration: only runs on macOS with the addon built AND this
// process trusted for Accessibility. Captures the AX tree of the running test
// process's own app is not possible, so we assert the snapshot lifecycle API
// contract against pid 0 (the system-wide root), which is always resolvable.
describe('native AX snapshot lifecycle (real addon)', () => {
  const native = loadComputerUseNative();
  const trusted = Boolean(native?.axIsTrusted?.());

  it.skipIf(!native || !trusted)('captures, counts, and releases a snapshot', () => {
    const before = native!.axSnapshotCount();
    const json = native!.getAxElements(0, 1);
    const snap = parseAxSnapshot(json);
    expect(snap).not.toBeNull();
    expect(native!.axSnapshotCount()).toBe(before + 1);
    native!.releaseSnapshot(snap!.snapshotId);
    expect(native!.axSnapshotCount()).toBe(before);
  });

  it.skipIf(!native)('getAxElements throws or returns valid JSON, never crashes', () => {
    try {
      const json = native!.getAxElements(1, 0);
      expect(parseAxSnapshot(json)).not.toBeNull();
    } catch (e) {
      // Permission-denied is an acceptable structured failure.
      expect(e instanceof Error).toBe(true);
    }
  });
});
