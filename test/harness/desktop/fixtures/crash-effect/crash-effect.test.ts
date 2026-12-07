import { expect, test } from 'bun:test';
import path from 'node:path';
import { createCrashEffectFixture } from './index.mjs';

async function until(fn: () => boolean) {
  const end = Date.now() + 3000;
  while (Date.now() < end) {
    if (fn()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw Error('FIXTURE_STAGE_TIMEOUT');
}
for (const mode of ['before-effect', 'after-effect', 'complete'])
  test(`SC21 real private subprocess counter/control ${mode}`, async () => {
    if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_HARNESS_REQUIRED');
    const fixture = await createCrashEffectFixture({ directory: path.join(process.env.LILKA_DATA_DIR, `effect-${crypto.randomUUID()}`), mode });
    const child = Bun.spawn(fixture.argv, { stdout: 'pipe', stderr: 'pipe' });
    try {
      await until(() => fixture.events.some((event) => event.stage === (mode === 'complete' ? 'ownership-ready' : mode)));
      expect(await fixture.count()).toBe(mode === 'after-effect' ? 1 : 0);
      if (mode === 'complete') {
        const pid = fixture.events.find((event) => event.stage === 'ownership-ready')!.pid;
        expect(pid).toBe(child.pid);
        expect(() => process.kill(pid, 0)).not.toThrow();
        expect(fixture.events.some((event) => event.stage === 'effect-committed')).toBe(false);
      }
      fixture.release();
      expect(await child.exited).toBe(0);
      expect(await fixture.count()).toBe(1);
      expect(await new Response(child.stdout).text()).toContain('CRASH_FIXTURE_EFFECT_ACK_1');
      expect(fixture.events.filter((event) => event.stage === 'started')).toHaveLength(1);
      // A second actual invocation cannot repeat the side effect; exclusive claim rejects it.
      const second = Bun.spawn(fixture.argv, { stdout: 'pipe', stderr: 'pipe' });
      await until(() => fixture.events.filter((event) => event.stage === 'started').length === 2);
      if (mode === 'before-effect' || mode === 'complete') {
        await until(() => fixture.events.filter((event) => event.stage === (mode === 'complete' ? 'ownership-ready' : 'before-effect')).length === 2);
        fixture.release();
      }
      expect(await second.exited).not.toBe(0);
      expect(await fixture.count()).toBe(1);
    } finally {
      child.kill(9);
      await fixture.close();
    }
  });

for (const mode of ['before-effect', 'after-effect'])
  test(`SC21 literal private fixture SIGKILL leaves exact effect count ${mode}`, async () => {
    if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_HARNESS_REQUIRED');
    const fixture = await createCrashEffectFixture({ directory: path.join(process.env.LILKA_DATA_DIR, `kill-effect-${crypto.randomUUID()}`), mode });
    const child = Bun.spawn(fixture.argv, { stdout: 'pipe', stderr: 'pipe' });
    try {
      await until(() => fixture.events.some((event) => event.stage === mode));
      child.kill(9);
      expect(await child.exited).not.toBe(0);
      expect(await fixture.count()).toBe(mode === 'before-effect' ? 0 : 1);
      expect(fixture.events.filter((event) => event.stage === 'started')).toHaveLength(1);
    } finally {
      child.kill(9);
      await fixture.close();
    }
  });
