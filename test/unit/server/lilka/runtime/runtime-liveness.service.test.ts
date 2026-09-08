import { describe, expect, it } from 'bun:test';
import { unlinkSync } from 'node:fs';
import { RuntimeLivenessService, resolveRuntimeHeartbeatPath } from '@/server/shared/modules/runtime/runtime-liveness.service';

describe('RuntimeLivenessService', () => {
  it('tracks active generations and reports lag snapshot', () => {
    const previousHeartbeatFile = process.env.LILKA_RUNTIME_HEARTBEAT_FILE;
    process.env.LILKA_RUNTIME_HEARTBEAT_FILE = `/tmp/lilka-runtime-liveness-${Date.now()}.json`;
    const service = new RuntimeLivenessService();

    expect(service.snapshot().activeGenerations).toBe(0);

    service.acquireGeneration();
    service.acquireGeneration();
    expect(service.snapshot().activeGenerations).toBe(2);

    service.releaseGeneration();
    expect(service.snapshot().activeGenerations).toBe(1);

    service.releaseGeneration();
    service.releaseGeneration();
    expect(service.snapshot().activeGenerations).toBe(0);

    service.onModuleDestroy();
    try {
      unlinkSync(resolveRuntimeHeartbeatPath());
    } catch {
      /* best effort */
    }
    if (previousHeartbeatFile === undefined) delete process.env.LILKA_RUNTIME_HEARTBEAT_FILE;
    else process.env.LILKA_RUNTIME_HEARTBEAT_FILE = previousHeartbeatFile;
  });
});
