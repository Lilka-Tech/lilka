import { describe, expect, it } from 'bun:test';

describe('ExecutionPanel', () => {
  it('module exports ExecutionPanel', async () => {
    const mod = await import(
      '@/client/lilka/modes/cowork/components/organisms/AgencyDetail/ExecutionPanel.js'
    );
    expect(mod.ExecutionPanel || mod.default).toBeDefined();
  });
});
