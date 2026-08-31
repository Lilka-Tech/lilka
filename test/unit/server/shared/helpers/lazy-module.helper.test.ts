import { describe, expect, it } from 'bun:test';
import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';

describe('lazyModule', () => {
  it('shares one load across concurrent callers and reuses the result', async () => {
    let calls = 0;
    const load = lazyModule(async () => ({ call: ++calls }));
    const [first, second] = await Promise.all([load(), load()]);
    expect(first).toBe(second);
    expect(await load()).toBe(first);
    expect(calls).toBe(1);
  });

  it('clears a rejected load so the next call can retry', async () => {
    let calls = 0;
    const load = lazyModule(async () => {
      calls += 1;
      if (calls === 1) throw new Error('temporary');
      return 'ready';
    });
    await expect(load()).rejects.toThrow('temporary');
    await expect(load()).resolves.toBe('ready');
    expect(calls).toBe(2);
  });
});
