import { describe, expect, it } from 'bun:test';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { LayaRuntimeService } from '@/server/lilka/cognitive-runtime/application/services/laya-runtime.service';
import { DecisionInputSchema } from '@/server/lilka/cognitive-runtime/inbound/routers/laya-runtime.router';

const healthResponse = () => new Response(JSON.stringify({ engine: 'laya', checkpoint: 'laya-typed-decisions-mlx' }), { status: 200 });

describe('LayaRuntimeService', () => {
  it('serializes concurrent starts, binds loopback, stops its child, and cleans up on shutdown', async () => {
    let running = false;
    let exitCode: number | null = null;
    const child = new EventEmitter() as EventEmitter & { stderr: PassThrough; exitCode: number | null; pid: number; kill: (signal: string) => boolean };
    child.stderr = new PassThrough();
    child.pid = 4242;
    Object.defineProperty(child, 'exitCode', { get: () => exitCode });
    child.kill = () => {
      exitCode = 0;
      running = false;
      queueMicrotask(() => child.emit('exit', 0));
      return true;
    };
    const spawnCalls: unknown[][] = [];
    const spawnProcess = (...args: unknown[]) => {
      spawnCalls.push(args);
      running = true;
      exitCode = null;
      return child;
    };
    const service = new LayaRuntimeService({
      checkpointPath: '/usr/bin/true',
      pythonPath: '/usr/bin/true',
      serverPath: '/usr/bin/true',
      spawnProcess: spawnProcess as never,
      fetch: async () => {
        if (!running) throw new Error('unavailable');
        return healthResponse();
      },
      portOpen: async () => false,
    });

    const [first, second] = await Promise.all([service.start(), service.start()]);
    expect(first).toMatchObject({ ownership: 'lilka', canStop: true, pid: 4242 });
    expect(second).toMatchObject({ ownership: 'lilka' });
    expect(spawnCalls).toHaveLength(1);
    expect(spawnCalls[0]?.[1]).toEqual(['/usr/bin/true', '--model', '/usr/bin/true', '--host', '127.0.0.1', '--port', '1235']);
    expect(await service.stop()).toMatchObject({ state: 'stopped', ownership: 'stopped' });

    await service.start();
    await service.onApplicationShutdown();
    expect(running).toBe(false);
  });

  it('does not spawn when the configured checkpoint is missing', async () => {
    let spawnCount = 0;
    const service = new LayaRuntimeService({
      checkpointPath: '/definitely/missing/laya-checkpoint',
      spawnProcess: (() => {
        spawnCount += 1;
        throw new Error('must not spawn');
      }) as never,
      fetch: async () => {
        throw new Error('unavailable');
      },
      portOpen: async () => false,
    });

    expect(service.start()).rejects.toThrow('Laya checkpoint not found');
    expect(spawnCount).toBe(0);
  });

  it('does not spawn when the configured Python runtime is missing', async () => {
    let spawnCount = 0;
    const service = new LayaRuntimeService({
      checkpointPath: '/usr/bin/true',
      pythonPath: '/definitely/missing/laya-python',
      serverPath: '/usr/bin/true',
      spawnProcess: (() => {
        spawnCount += 1;
        throw new Error('must not spawn');
      }) as never,
      fetch: async () => {
        throw new Error('unavailable');
      },
      portOpen: async () => false,
    });

    expect(service.start()).rejects.toThrow('Laya Python runtime not found');
    expect(spawnCount).toBe(0);
  });

  it('reports a healthy unowned runtime as external and refuses to stop it', async () => {
    const service = new LayaRuntimeService({ fetch: async () => healthResponse(), portOpen: async () => true });

    expect(await service.status()).toMatchObject({ state: 'healthy', ownership: 'external', canStart: false, canStop: false });
    expect(await service.stop()).toMatchObject({ state: 'healthy', ownership: 'external', canStop: false });
  });

  it('distinguishes an occupied unhealthy port from a stopped runtime', async () => {
    const fetchUnavailable = async () => {
      throw new Error('unavailable');
    };
    const occupied = new LayaRuntimeService({ fetch: fetchUnavailable, portOpen: async () => true });
    const stopped = new LayaRuntimeService({ fetch: fetchUnavailable, portOpen: async () => false });

    expect(await occupied.status()).toMatchObject({ state: 'unhealthy', ownership: 'external', canStart: false, canStop: false });
    expect(await stopped.status()).toMatchObject({ state: 'stopped', ownership: 'stopped', canStart: true, canStop: false });
  });

  it('sends the canonical typed-decision payload to the shared runtime', async () => {
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    const service = new LayaRuntimeService({
      fetch: async (url, init) => {
        requests.push({ url: String(url), init });
        return init?.method === 'POST' ? new Response(JSON.stringify({ answers: { next: { choice: 'inspect' } } }), { status: 200 }) : healthResponse();
      },
      portOpen: async () => true,
    });

    const result = await service.decide({
      state: 'Ambiguous destructive command',
      questionId: 'next',
      instructions: 'Choose the safest action',
      candidates: [
        { id: 'execute', description: 'Execute now' },
        { id: 'inspect', description: 'Inspect first' },
      ],
    });

    expect(result).toEqual({ answers: { next: { choice: 'inspect' } } });
    expect(JSON.parse(String(requests[1]?.init?.body))).toEqual({
      model: 'laya-typed-decisions',
      state: 'Ambiguous destructive command',
      questions: {
        next: {
          type: 'choice',
          instructions: 'Choose the safest action',
          criteria: { execute: 'Execute now', inspect: 'Inspect first' },
        },
      },
    });
    expect(requests[1]?.url).toBe('http://127.0.0.1:1235/v1/systemone');
  });
});

describe('DecisionInputSchema', () => {
  it('rejects duplicate or incomplete candidate IDs before inference', () => {
    const base = { state: 'state', questionId: 'decision', instructions: 'choose' };
    expect(
      DecisionInputSchema.safeParse({
        ...base,
        candidates: [
          { id: 'same', description: 'A' },
          { id: 'same', description: 'B' },
        ],
      }).success,
    ).toBe(false);
    expect(DecisionInputSchema.safeParse({ ...base, candidates: [{ id: 'only', description: 'A' }] }).success).toBe(false);
  });
});
