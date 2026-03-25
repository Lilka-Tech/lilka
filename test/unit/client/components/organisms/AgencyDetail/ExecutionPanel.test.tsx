import { describe, expect, it } from 'bun:test';

describe('ExecutionPanel', () => {
  it('module exports ExecutionPanel', async () => {
    const mod = await import('@/client/components/organisms/AgencyDetail/ExecutionPanel');
    expect(mod.ExecutionPanel || mod.default).toBeDefined();
  });
});
