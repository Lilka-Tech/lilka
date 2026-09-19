import { describe, expect, it } from 'bun:test';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { providerFetch } from '@/server/shared/modules/ai/provider-fetch';
import {
  assertSystem2Allowed,
  bindWithoutSystem2,
  isSystem2Forbidden,
  isSystem2ForbiddenForRun,
  System1OnlyUnsupportedError,
  withoutSystem2,
} from '@/server/shared/modules/ai/system2-execution-policy';

const logger = { info() {} };
const config = { name: 'fake', provider: { name: 'fake', apiKey: '', authFields: [] } };

describe('System 1 Only execution boundary (CRP-30/37)', () => {
  it('keeps async children restricted without contaminating concurrent generative runs', async () => {
    const observations: boolean[] = [];
    const blocked = withoutSystem2(async () => {
      await Promise.resolve();
      observations.push(isSystem2Forbidden());
      await withoutSystem2(async () => {
        await Promise.resolve();
        observations.push(isSystem2Forbidden());
      });
      expect(() => assertSystem2Allowed('child')).toThrow('SYSTEM_1_ONLY_UNSUPPORTED: child');
    });
    expect(isSystem2Forbidden()).toBe(false);
    await Promise.all([blocked, Promise.resolve().then(() => observations.push(isSystem2Forbidden()))]);
    expect(observations.filter(Boolean)).toHaveLength(2);
    expect(observations.filter((value) => !value)).toHaveLength(1);
    expect(isSystem2Forbidden()).toBe(false);
  });

  it('binds generator next, catch and finally while retaining the active run policy', async () => {
    const observations: Array<[string, boolean]> = [];
    async function* source() {
      try {
        observations.push(['start', isSystem2Forbidden()]);
        yield 1;
      } catch {
        observations.push(['catch', isSystem2Forbidden()]);
        yield 2;
      } finally {
        await Promise.resolve();
        observations.push(['finally', isSystem2Forbidden()]);
      }
      return 3;
    }
    const stream = bindWithoutSystem2(source(), 'run-closed');
    expect(await stream.next()).toEqual({ done: false, value: 1 });
    expect(isSystem2ForbiddenForRun('run-closed')).toBe(true);
    expect(isSystem2Forbidden()).toBe(false);
    expect(await stream.throw(new Error('injected'))).toEqual({ done: false, value: 2 });
    expect(await stream.return(9)).toEqual({ done: true, value: 9 });
    expect(isSystem2ForbiddenForRun('run-closed')).toBe(false);
    expect(observations).toEqual([
      ['start', true],
      ['catch', true],
      ['finally', true],
    ]);
  });

  it('retains a shared run restriction until every bound stream has settled', async () => {
    async function* source() {
      yield 1;
      return 2;
    }
    const first = bindWithoutSystem2(source(), 'shared');
    const second = bindWithoutSystem2(source(), 'shared');
    await first.next();
    await second.next();
    await first.return(2);
    expect(isSystem2ForbiddenForRun('shared')).toBe(true);
    await first.next();
    expect(isSystem2ForbiddenForRun('shared')).toBe(true);
    await second.next();
    expect(isSystem2ForbiddenForRun('shared')).toBe(false);
  });

  it('cleans failed and disposed stream policies', async () => {
    async function* failure() {
      yield await Promise.reject(new Error('fail'));
    }
    await expect(bindWithoutSystem2(failure(), 'failed').next()).rejects.toThrow('fail');
    expect(isSystem2ForbiddenForRun('failed')).toBe(false);
    let finalized = false;
    async function* source() {
      try {
        yield 1;
      } finally {
        finalized = isSystem2Forbidden();
      }
    }
    const stream = bindWithoutSystem2(source(), 'disposed');
    await stream.next();
    await stream[Symbol.asyncDispose]();
    expect(finalized).toBe(true);
    expect(isSystem2ForbiddenForRun('disposed')).toBe(false);
  });

  it('rejects provider resolution before credentials or factory effects', async () => {
    let calls = 0;
    const port = new AiPort(
      logger as never,
      {
        create: () => {
          calls++;
          return {};
        },
      } as never,
    );
    let error: unknown;
    try {
      await withoutSystem2(() => port.getModelInstanceAsync(config as never));
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(System1OnlyUnsupportedError);
    expect(error).toMatchObject({ code: 'SYSTEM_1_ONLY_UNSUPPORTED', reason: 'provider_resolution' });
    expect(calls).toBe(0);
  });

  it('blocks a provider HTTP request before network dispatch', () => {
    expect(() => withoutSystem2(() => providerFetch('http://127.0.0.1:1/forbidden'))).toThrow('SYSTEM_1_ONLY_UNSUPPORTED: provider_request');
  });

  it('blocks cached and OAuth model calls inside a closed run but permits unrelated calls', async () => {
    const effects: string[] = [];
    const model = {
      provider: 'fake',
      doGenerate() {
        effects.push('generate');
        return 'generated';
      },
      doStream() {
        effects.push('stream');
        return 'streamed';
      },
    };
    for (const oauth of [false, true]) {
      const port = new AiPort(
        logger as never,
        { create: async () => model } as never,
        oauth ? ({ isOAuthProvider: () => true, getModelInstance: async () => model } as never) : undefined,
      );
      const cached = (await port.getModelInstanceAsync(config as never)) as unknown as typeof model;
      expect(() => withoutSystem2(() => cached.doGenerate())).toThrow('provider_generation');
      expect(() => withoutSystem2(() => cached.doStream())).toThrow('provider_generation');
      expect(cached.doGenerate()).toBe('generated');
      expect(cached.doStream()).toBe('streamed');
    }
    expect(effects).toEqual(['generate', 'stream', 'generate', 'stream']);
  });
});
