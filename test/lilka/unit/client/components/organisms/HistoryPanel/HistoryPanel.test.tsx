import { describe, expect, it } from 'bun:test';

describe('HistoryPanel', () => {
  it('module exports HistoryPanel', async () => {
    const mod = await import(
      '@/client/lilka/features/cowork/components/organisms/HistoryPanel/HistoryPanel.js'
    );
    expect(mod.HistoryPanel || mod.default).toBeDefined();
  });
});
