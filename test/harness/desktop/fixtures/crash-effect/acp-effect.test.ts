import { expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { crashAcpScenario } from '../../scenarios/crash-acp.mjs';
import { launchAcpFixture } from '../acp/launch.mjs';
import { createCrashEffectFixture } from './index.mjs';

async function until(fn: () => any) {
  const end = Date.now() + 5000;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw Error('ACP_EFFECT_DEADLINE');
}
for (const [point, mode] of [
  [3, 'before-effect'],
  [4, 'after-effect'],
  [5, 'complete'],
] as const)
  test(`SC21 actual stdio owned effect ${mode} preserves tool order and cancellation without PTY`, async () => {
    if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('PRIVATE_H01_REQUIRED');
    const root = path.dirname(process.env.LILKA_DATA_DIR),
      directory = path.join(process.env.LILKA_DATA_DIR, `acp-effect-${point}-${crypto.randomUUID()}`);
    await mkdir(directory, { recursive: true });
    const effect = await createCrashEffectFixture({ directory: path.join(directory, 'effect'), mode });
    let runtime: any;
    let lines: any;
    try {
      const scenario = await crashAcpScenario({ point, prefix: 'PREFIX', toolMode: mode }, effect, root);
      runtime = await launchAcpFixture({ directory, env: { ...process.env }, ownershipMode: 'external-supervisor', scenario });
      const messages: any[] = [];
      lines = createInterface({ input: runtime.child.stdout });
      lines.on('line', (line: string) => messages.push(JSON.parse(line)));
      const send = (id: number, method: string, params: any = {}) => runtime.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      send(1, 'initialize');
      await until(() => messages.find((x) => x.id === 1));
      send(2, 'session/new');
      const sessionId = (await until(() => messages.find((x) => x.id === 2))).result.sessionId;
      send(3, 'session/prompt', {
        sessionId,
        prompt: [{ type: 'text', text: `<messages>\n${JSON.stringify([{ role: 'user', content: `SC21_SYNTHETIC_CRASH_${point}` }])}\n</messages>` }],
      });
      if (point === 5) {
        await until(() => effect.events.some((event: any) => event.stage === 'ownership-ready'));
        expect(await effect.count()).toBe(0);
        const pid = effect.events.find((event: any) => event.stage === 'ownership-ready')!.pid;
        expect(() => process.kill(pid, 0)).not.toThrow();
        effect.release();
      }
      if (point === 5) await runtime.waitForEvent((event: any) => event.type === 'barrier' && event.name === 'crash-point');
      else await until(() => effect.events.some((event: any) => event.stage === mode));
      const updates = messages.filter((x) => x.method === 'session/update').map((x) => x.params.update);
      expect(updates[0].sessionUpdate).toBe('agent_message_chunk');
      expect(updates.find((x) => x.sessionUpdate === 'tool_call')?.toolCallId).toBe(`crash-shell-call-${point}`);
      expect(updates.filter((x) => x.sessionUpdate === 'tool_call_update')).toHaveLength(point === 5 ? 1 : 0);
      expect(await effect.count()).toBe(point === 3 ? 0 : 1);
      expect(messages.some((x) => x.id === 3)).toBe(false);
      expect(runtime.acceptedSequence).toHaveLength(1);
      send(4, 'session/cancel', { sessionId });
      expect((await until(() => messages.find((x) => x.id === 3))).result.stopReason).toBe('cancelled');
      expect(await effect.count()).toBe(point === 3 ? 0 : 1);
      if (point === 5) {
        const again = spawn(effect.argv[0], effect.argv.slice(1), { env: { ...process.env }, stdio: 'ignore' });
        const exited = new Promise((resolve) => again.once('close', resolve));
        await until(() => effect.events.filter((event: any) => event.stage === 'ownership-ready').length === 2);
        effect.release();
        const exit = await exited;
        expect(exit).not.toBe(0);
        expect(await effect.count()).toBe(1);
      }
    } finally {
      await runtime?.stop();
      lines?.close();
      await effect.close();
    }
  });
