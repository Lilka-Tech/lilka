import { expect, test } from 'bun:test';
import { launchAcpFixture } from '../../fixtures/acp/launch.mjs';

test.skipIf(process.platform !== 'darwin')('H01 OS supervisor launches real ACP without bypassing isolation', async () => {
  const { createHarnessEnvironment } = await import('../../runner/environment.mjs');
  const { createHarnessSupervisor } = await import('../../runner/supervisor.mjs');
  const environment = await createHarnessEnvironment();
  const supervisor = await createHarnessSupervisor({ environment, graceMs: 100 });
  let runtime: any;
  try {
    runtime = await launchAcpFixture({
      directory: environment.root,
      env: environment.env,
      spawn: supervisor.spawn,
      onProcess: ({ pid, role }: any) => supervisor.register(pid, role),
      scenario: { version: 1, id: 'sandbox', watchdogMs: 2000, turns: [{ steps: [] }] },
    });
    await runtime.waitForEvent((e: any) => e.type === 'ready', 3000);
    expect(supervisor.snapshot().some((p: any) => p.pid === runtime.child.pid)).toBe(true);
  } finally {
    await runtime?.stop();
    await supervisor.close();
    await environment.cleanup();
  }
});
