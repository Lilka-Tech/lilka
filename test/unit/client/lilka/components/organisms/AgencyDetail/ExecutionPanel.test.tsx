import { describe, expect, it } from 'bun:test';

describe('ExecutionPanel', () => {
  it('module exports ExecutionPanel', async () => {
    const mod = await import('@/client/lilka/features/cowork/components/organisms/AgencyDetail/ExecutionPanel/ExecutionPanel.js');
    expect(mod.ExecutionPanel || mod.default).toBeDefined();
  });
});
