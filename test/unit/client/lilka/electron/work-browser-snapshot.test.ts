import { describe, expect, it } from 'bun:test';
import { computeSnapshotDiff } from '@/client/lilka/electron/work-browser-snapshot';

describe('work-browser snapshot helpers', () => {
  it('computes line diff against a previous tree', () => {
    const previous = 'e1 button "Save"\ne2 link "Home"';
    const next = 'e1 button "Save"\ne3 link "Docs"';
    expect(computeSnapshotDiff(previous, next)).toContain('+ e3 link "Docs"');
    expect(computeSnapshotDiff(previous, next)).toContain('- e2 link "Home"');
  });

  it('returns full tree when previous is empty', () => {
    expect(computeSnapshotDiff('', 'e1 button "Go"')).toBe('e1 button "Go"');
  });
});
