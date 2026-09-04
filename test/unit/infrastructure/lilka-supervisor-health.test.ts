import { describe, expect, it } from 'bun:test';
import {
  parseHealthProbeBody,
  resolveActiveGenerationContext,
  resolveHealthFailureLimit,
  shouldApplyActiveGenerationGrace,
  shouldRestartAfterHealthFailures,
} from '../../../src/infrastructure/tooling/lilka-supervisor-health.mjs';

describe('lilka-supervisor-health', () => {
  it('parses active generation count from health payload', () => {
    expect(
      parseHealthProbeBody(
        JSON.stringify({
          product: 'lilka',
          liveness: { activeGenerations: 2, eventLoopLagMs: 12 },
        }),
      ),
    ).toEqual({ activeGenerations: 2, eventLoopLagMs: 12 });
  });

  it('extends failure budget while generation is active', () => {
    expect(resolveHealthFailureLimit(0, { baseLimit: 10, activeGenerationLimit: 45 })).toBe(10);
    expect(resolveHealthFailureLimit(1, { baseLimit: 10, activeGenerationLimit: 45 })).toBe(45);
  });

  it('does not restart until the active-generation budget is exhausted', () => {
    expect(shouldRestartAfterHealthFailures(6, 1, { baseLimit: 10, activeGenerationLimit: 45 })).toBe(false);
    expect(shouldRestartAfterHealthFailures(45, 1, { baseLimit: 10, activeGenerationLimit: 45 })).toBe(true);
  });

  it('keeps generation grace briefly after the last healthy probe', () => {
    const now = 1_000_000;
    expect(shouldApplyActiveGenerationGrace(1, now - 30_000, now)).toBe(true);
    expect(shouldApplyActiveGenerationGrace(1, now - 130_000, now)).toBe(false);
  });

  it('prefers heartbeat file when health probes fail during generation', () => {
    const heartbeatPath = `/tmp/lilka-heartbeat-test-${Date.now()}.json`;
    process.env.LILKA_RUNTIME_HEARTBEAT_FILE = heartbeatPath;
    Bun.write(heartbeatPath, JSON.stringify({ activeGenerations: 1, updatedAt: Date.now() }));

    expect(
      resolveActiveGenerationContext({
        lastActiveGenerations: 0,
        lastHealthyAt: 0,
        probeOk: false,
      }),
    ).toBe(1);

    delete process.env.LILKA_RUNTIME_HEARTBEAT_FILE;
  });
});
