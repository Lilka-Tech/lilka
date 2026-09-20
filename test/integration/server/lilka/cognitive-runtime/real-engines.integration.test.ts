import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { REAL_ACP_ENGINES, runRealAcpPrompt, writeAndRecoverRealMemory } from '../../../../fixtures/cognitive-runtime/real-engine-harness';

// Explicit opt-in prevents normal offline CI from using a developer's authenticated accounts.
// Once opted in, missing executables, missing auth, timeouts and inference failures all fail.
// These are CRU-18/29 prerequisites, not full Agent/policy/browser E2E coverage.
const enabled = process.env.LILKA_COGNITIVE_REAL_ENGINES === '1';

describe.skipIf(!enabled)('CRU-18/29 actual engine prerequisites', () => {
  for (const engine of REAL_ACP_ENGINES) {
    test(`${engine} returns a fresh marker through the real ACP adapter and closes its process`, async () => {
      const marker = `LILKA_COGNITIVE_${randomUUID().replaceAll('-', '')}`;
      const evidence = await runRealAcpPrompt(engine, `Reply with exactly this token, without formatting: ${marker}`);
      expect(evidence.result.text.trim()).toBe(marker);
      expect(evidence.result.finishReason).toBe('stop');
      expect(evidence.events.some((event) => event.type === 'finish')).toBe(true);
      expect(evidence.events.filter((event) => event.type === 'tool-call' || event.type === 'tool-result')).toEqual([]);
      expect(evidence.workspaceEntries).toEqual([]);
      expect(evidence.spawnedProcesses).toBe(1);
      expect(evidence.processesExited).toBe(true);
      console.info(JSON.stringify({ engine, version: evidence.version, elapsedMs: evidence.elapsedMs, status: 'PASS', boundary: 'actual-acp-adapter' }));
    }, 100_000);
  }

  test('ai-memory persists a fresh value across process shutdown and retrieves it from a new gateway', async () => {
    const marker = `lilka_memory_${randomUUID().replaceAll('-', '')}`;
    const evidence = await writeAndRecoverRealMemory(marker);
    expect(evidence.read).toContain(marker);
    expect(evidence.query).toContain(marker);
    console.info(JSON.stringify({ engine: 'ai-memory', version: evidence.runtimeVersion, status: 'PASS', boundary: 'actual-write-reopen-read-query' }));
  }, 100_000);
});
