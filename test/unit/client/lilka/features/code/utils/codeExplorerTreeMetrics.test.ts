import { describe, expect, it } from 'bun:test';
import { resolveCodeExplorerTreeMetrics } from '@/client/lilka/features/code/utils/codeExplorerTreeMetrics';

describe('resolveCodeExplorerTreeMetrics', () => {
  it('returns larger metrics for comfortable density', () => {
    const compact = resolveCodeExplorerTreeMetrics('compact');
    const comfortable = resolveCodeExplorerTreeMetrics('comfortable');

    expect(comfortable.fontSize).toBeGreaterThan(compact.fontSize);
    expect(comfortable.iconSize).toBeGreaterThan(compact.iconSize);
    expect(comfortable.rowMinHeight).toBeGreaterThan(compact.rowMinHeight);
  });

  it('defaults to the standard tree size', () => {
    expect(resolveCodeExplorerTreeMetrics(undefined)).toEqual(resolveCodeExplorerTreeMetrics('default'));
  });
});
