import { describe, expect, it } from 'bun:test';
import { describeMemoryContentSummary } from '@/client/lilka/features/memories/memoryUiShared';

describe('describeMemoryContentSummary', () => {
  it('reports loading state', () => {
    const summary = describeMemoryContentSummary({ loading: true, hasMainMemory: false, granularCount: 0 });
    expect(summary.label).toBe('Verificando memórias…');
    expect(summary.isEmpty).toBe(false);
  });

  it('reports empty scope without implying sync failure', () => {
    const summary = describeMemoryContentSummary({ loading: false, hasMainMemory: false, granularCount: 0 });
    expect(summary.label).toBe('Nenhuma memória neste escopo');
    expect(summary.detail).toContain('sincronização');
    expect(summary.isEmpty).toBe(true);
  });

  it('reports partial consolidation when only granular entries exist', () => {
    const summary = describeMemoryContentSummary({ loading: false, hasMainMemory: false, granularCount: 2 });
    expect(summary.label).toBe('Consolidação pendente');
    expect(summary.isEmpty).toBe(false);
  });

  it('reports full availability when main and granular memories exist', () => {
    const summary = describeMemoryContentSummary({ loading: false, hasMainMemory: true, granularCount: 3 });
    expect(summary.label).toBe('Memórias disponíveis');
    expect(summary.detail).toContain('3 entradas granulares');
    expect(summary.isEmpty).toBe(false);
  });
});
