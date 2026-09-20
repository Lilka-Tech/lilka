import 'reflect-metadata';
import { describe, expect, it, spyOn } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { createPersistedRuntimeHarness } from '../../../fixtures/cognitive-runtime/persisted-runtime-harness';

async function withOperationalSentinels(run: (assertPreserved: () => Promise<void>) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-caller-sentinel-'));
  const previousData = process.env.LILKA_DATA_DIR;
  const previousHeartbeat = process.env.LILKA_RUNTIME_HEARTBEAT_FILE;
  const bridge = join(directory, 'computer-history', '.runtime', 'bridge.json');
  const heartbeat = join(directory, 'runtime-heartbeat.json');
  const credentialSentinel = JSON.stringify({
    token: 'synthetic-sentinel',
    pid: 1,
    port: 9999,
  });
  await mkdir(dirname(bridge), { recursive: true });
  await writeFile(bridge, credentialSentinel);
  await writeFile(heartbeat, 'synthetic-heartbeat');
  process.env.LILKA_DATA_DIR = directory;
  process.env.LILKA_RUNTIME_HEARTBEAT_FILE = heartbeat;
  try {
    await run(async () => {
      expect(await readFile(bridge, 'utf8')).toBe(credentialSentinel);
      expect(await readFile(heartbeat, 'utf8')).toBe('synthetic-heartbeat');
      expect(process.env.LILKA_DATA_DIR).toBe(directory);
      expect(process.env.LILKA_RUNTIME_HEARTBEAT_FILE).toBe(heartbeat);
    });
  } finally {
    if (previousData === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previousData;
    if (previousHeartbeat === undefined) delete process.env.LILKA_RUNTIME_HEARTBEAT_FILE;
    else process.env.LILKA_RUNTIME_HEARTBEAT_FILE = previousHeartbeat;
    await rm(directory, { recursive: true, force: true });
  }
}

describe('persisted runtime fixture isolation', () => {
  it('preserves caller credentials, heartbeat and environment through bootstrap, generation and teardown', async () => {
    await withOperationalSentinels(async (assertPreserved) => {
      const harness = await createPersistedRuntimeHarness();
      try {
        await assertPreserved();
        const result = await harness.run({
          strategy: ExecutionStrategy.SYSTEM_1_FIRST,
        });
        expect(result.effect).toEqual({ enabled: true, count: 2 });
        await assertPreserved();
      } finally {
        await harness.close();
      }
      await assertPreserved();
    });
  });

  it('preserves caller state when initialization fails after application bootstrap', async () => {
    await withOperationalSentinels(async (assertPreserved) => {
      const failingProvider = spyOn(CreateProviderUseCase.prototype, 'execute').mockRejectedValueOnce(new Error('synthetic provider setup failure'));
      try {
        await expect(createPersistedRuntimeHarness()).rejects.toThrow('synthetic provider setup failure');
        await assertPreserved();
      } finally {
        failingProvider.mockRestore();
      }
    });
  });
});
