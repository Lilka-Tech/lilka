import { expect, it } from 'bun:test';
import { spawn } from 'node:child_process';
import { verifyMemoryProcessExit } from '@/server/lilka/memories/domain/services/memory-process-exit';

it('does not mistake a live process or missing identity for verified termination', async () => {
  await expect(verifyMemoryProcessExit(process.pid, 10)).rejects.toThrow('still running');
  await expect(verifyMemoryProcessExit(0)).rejects.toThrow('identity unavailable');
  // Signal zero above only probes existence; this process remains alive.
  expect(process.kill(process.pid, 0)).toBe(true);
});

it('verifies that a real child is gone after its close event', async () => {
  const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' });
  const pid = child.pid!;
  await new Promise<void>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', () => resolve());
  });
  await verifyMemoryProcessExit(pid);
  expect(pid).toBeGreaterThan(0);
});
