import { afterEach, describe, expect, it } from 'bun:test';
import { createServer } from 'node:http';
import { unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { get } from 'node:http';
import {
  DEFAULT_ACTIVE_GENERATION_FAILURE_LIMIT,
  DEFAULT_HEALTH_FAILURE_LIMIT,
  parseHealthProbeBody,
  resolveActiveGenerationContext,
} from '../../../src/infrastructure/tooling/lilka-supervisor-health.mjs';
import {
  createSupervisorMonitorState,
  runSupervisorMonitorTick,
} from '../../scripts/supervisor-monitor.mjs';

const HEALTH_INTERVAL_MS = 2_000;
const ACTIVE_GENERATION_FAILURE_LIMIT = DEFAULT_ACTIVE_GENERATION_FAILURE_LIMIT;
const BASE_FAILURE_LIMIT = DEFAULT_HEALTH_FAILURE_LIMIT;

function simulateFailingProbe() {
  return { ok: false, activeGenerations: 0, eventLoopLagMs: 0 } as const;
}

function simulateHealthyProbe(activeGenerations: number) {
  return { ok: true, activeGenerations, eventLoopLagMs: 0 } as const;
}

describe('supervisor generation grace integration', () => {
  let heartbeatPath = '';
  let previousHeartbeatEnv: string | undefined;

  afterEach(() => {
    if (heartbeatPath) {
      try {
        unlinkSync(heartbeatPath);
      } catch {
        /* best effort */
      }
    }
    if (previousHeartbeatEnv === undefined) delete process.env.LILKA_RUNTIME_HEARTBEAT_FILE;
    else process.env.LILKA_RUNTIME_HEARTBEAT_FILE = previousHeartbeatEnv;
  });

  it('waits for the full active-generation budget before restarting when health stays slow', () => {
    const state = createSupervisorMonitorState({
      healthFailureLimit: BASE_FAILURE_LIMIT,
      activeGenerationFailureLimit: ACTIVE_GENERATION_FAILURE_LIMIT,
    });

    // One successful probe saw generation active, then health becomes slow/unresponsive.
    const bootstrap = runSupervisorMonitorTick(state, simulateHealthyProbe(1));
    expect(bootstrap.shouldRestart).toBe(false);

    const restarts: number[] = [];
    for (let tick = 1; tick <= ACTIVE_GENERATION_FAILURE_LIMIT; tick += 1) {
      const result = runSupervisorMonitorTick(state, simulateFailingProbe());
      if (result.shouldRestart) restarts.push(tick);
    }

    expect(restarts).toEqual([ACTIVE_GENERATION_FAILURE_LIMIT]);
    expect(restarts[0]).toBeGreaterThan(BASE_FAILURE_LIMIT);
    expect(restarts[0] * HEALTH_INTERVAL_MS).toBeGreaterThanOrEqual(90_000);
  });

  it('uses the heartbeat file when health probes fail before any successful liveness response', () => {
    heartbeatPath = join(tmpdir(), `lilka-supervisor-heartbeat-${Date.now()}.json`);
    previousHeartbeatEnv = process.env.LILKA_RUNTIME_HEARTBEAT_FILE;
    process.env.LILKA_RUNTIME_HEARTBEAT_FILE = heartbeatPath;
    writeFileSync(heartbeatPath, JSON.stringify({ activeGenerations: 1, updatedAt: Date.now() }), 'utf8');

    const state = createSupervisorMonitorState({
      healthFailureLimit: BASE_FAILURE_LIMIT,
      activeGenerationFailureLimit: ACTIVE_GENERATION_FAILURE_LIMIT,
    });
    state.ready = true;

    const firstSlowTick = runSupervisorMonitorTick(state, simulateFailingProbe());
    expect(firstSlowTick.activeGenerations).toBe(1);
    expect(firstSlowTick.failureLimit).toBe(ACTIVE_GENERATION_FAILURE_LIMIT);
    expect(firstSlowTick.shouldRestart).toBe(false);
  });

  it('restarts quickly when no generation is active and health stays down', () => {
    const state = createSupervisorMonitorState({
      healthFailureLimit: BASE_FAILURE_LIMIT,
      activeGenerationFailureLimit: ACTIVE_GENERATION_FAILURE_LIMIT,
    });

    runSupervisorMonitorTick(state, simulateHealthyProbe(0));

    let restartTick = 0;
    for (let tick = 1; tick <= BASE_FAILURE_LIMIT; tick += 1) {
      const result = runSupervisorMonitorTick(state, simulateFailingProbe());
      if (result.shouldRestart) restartTick = tick;
    }

    expect(restartTick).toBe(BASE_FAILURE_LIMIT);
    expect(restartTick * HEALTH_INTERVAL_MS).toBeLessThan(30_000);
  });

  it('parses a real slow-health HTTP probe against a mock server with active generation', async () => {
    heartbeatPath = join(tmpdir(), `lilka-supervisor-http-${Date.now()}.json`);
    previousHeartbeatEnv = process.env.LILKA_RUNTIME_HEARTBEAT_FILE;
    process.env.LILKA_RUNTIME_HEARTBEAT_FILE = heartbeatPath;
    writeFileSync(heartbeatPath, JSON.stringify({ activeGenerations: 1, updatedAt: Date.now() }), 'utf8');

    const server = createServer((_request, response) => {
      setTimeout(() => {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ product: 'lilka', liveness: { activeGenerations: 1, eventLoopLagMs: 0 } }));
      }, 150);
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('mock health server did not bind');

    const probe = await new Promise<{ ok: boolean; activeGenerations: number; eventLoopLagMs: number }>((resolve) => {
      const request = get(`http://127.0.0.1:${address.port}/health`, (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          body += chunk;
        });
        response.once('end', () => {
          resolve({ ok: (response.statusCode ?? 500) < 400, ...parseHealthProbeBody(body) });
        });
      });
      request.setTimeout(50, () => {
        request.destroy();
        resolve({ ok: false, activeGenerations: 0, eventLoopLagMs: 0 });
      });
      request.once('error', () => resolve({ ok: false, activeGenerations: 0, eventLoopLagMs: 0 }));
    });

    expect(probe.ok).toBe(false);

    const activeGenerations = resolveActiveGenerationContext({
      lastActiveGenerations: 0,
      lastHealthyAt: 0,
      probeOk: false,
    });
    expect(activeGenerations).toBe(1);

    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });
});
