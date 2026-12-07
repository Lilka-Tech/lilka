import { expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import {
  assertOwnedInspectorListener,
  connectOwnedInspector,
  createOwnedWindowController,
  validateInspectorTarget,
} from '../runner/owned-window-controller.mjs';

function fake() {
  let minimized = false,
    closed = 0,
    start = 'owned-start',
    identity: any = { pid: 1234, execPath: process.execPath, electron: '41.3.0', requireAvailable: false, builtinModuleAvailable: true };
  const expressions: string[] = [];
  return {
    expressions,
    get closed() {
      return closed;
    },
    setStart(v: string) {
      start = v;
    },
    setIdentity(v: any) {
      identity = v;
    },
    options: {
      port: 12345,
      pid: 1234,
      executable: process.execPath,
      rendererUrl: 'file:///private/owned/index.html#/chat',
      supervisor: { snapshot: async () => [{ pid: 1234, role: 'electron-main', startTime: start }] },
      assertListener: () => true,
      connect: async () => ({
        evaluate: async (expression: string) => {
          expressions.push(expression);
          if (expression.startsWith('({pid:')) return identity;
          if (expression.includes('w.minimize()')) minimized = true;
          if (expression.includes('w.restore()')) minimized = false;
          return { windowId: 7, nativeMinimized: minimized, isVisible: true, isFocused: !minimized };
        },
        close: async () => {
          closed++;
        },
      }),
    },
  };
}
test('owned controller binds one native window and restores with fresh PID/start/executable proofs', async () => {
  const f = fake();
  const c = await createOwnedWindowController(f.options);
  try {
    expect((await c.minimize()).nativeMinimized).toBe(true);
    expect((await c.restore()).nativeMinimized).toBe(false);
    expect((await c.snapshot()).ownership.startTime).toBe('owned-start');
    expect(f.expressions.some((s) => s.includes("process.getBuiltinModule('module').createRequire"))).toBe(true);
    f.setStart('PID-reused');
    await expect(c.minimize()).rejects.toThrow('identity');
  } finally {
    await c.close();
  }
  expect(f.closed).toBe(1);
  await expect(c.snapshot()).rejects.toThrow('closed');
});
test('foreign inspector cannot reach any BrowserWindow action and socket cleanup is awaited', async () => {
  const f = fake();
  f.setIdentity({ pid: 5678, execPath: process.execPath, electron: '41', requireAvailable: true });
  await expect(createOwnedWindowController(f.options)).rejects.toThrow('foreign');
  expect(f.expressions).toHaveLength(1);
  expect(f.closed).toBe(1);
});
test('loopback target and OS TCP listener ownership are strict, bounded and not inferred from claimed runtime PID', () => {
  expect(validateInspectorTarget([{ webSocketDebuggerUrl: 'ws://127.0.0.1:12345/owned-uuid' }], 12345)).toContain('owned-uuid');
  for (const url of ['ws://localhost:12345/x', 'ws://127.0.0.1:9/x', 'ws://evil:12345/x', 'ws://user@127.0.0.1:12345/x'])
    expect(() => validateInspectorTarget([{ webSocketDebuggerUrl: url }], 12345)).toThrow();
  expect(
    assertOwnedInspectorListener(1234, 12345, {
      exec: (_c: any, _a: any, opts: any) => {
        expect(opts.timeout).toBe(3000);
        expect(opts.maxBuffer).toBe(16384);
        return 'p1234\nn127.0.0.1:12345\n';
      },
    }),
  ).toBe(true);
  for (const result of ['p5678\nn127.0.0.1:12345\n', 'p1234\nn*:12345\n', 'p1234\nn[::]:12345\n'])
    expect(() => assertOwnedInspectorListener(1234, 12345, { exec: () => result })).toThrow();
});
test('real private Node inspector socket is owned and bounded; non-Electron process cannot become a window controller', async () => {
  const server = createServer();
  await new Promise<void>((r, j) => {
    server.once('error', j);
    server.listen(0, '127.0.0.1', r);
  });
  const port = (server.address() as any).port;
  await new Promise<void>((r) => server.close(() => r()));
  const script = path.join(process.env.LILKA_DATA_DIR!, `owned-inspector-${process.pid}.mjs`);
  await writeFile(script, 'setInterval(()=>{},1000);setTimeout(()=>process.exit(0),15000);');
  const child = spawn(process.env.LILKA_HARNESS_NODE_PATH!, [`--inspect=127.0.0.1:${port}`, script], { env: process.env, stdio: ['ignore', 'ignore', 'pipe'] });
  const exited = new Promise<void>((r) => child.once('close', () => r()));
  let client: any;
  try {
    client = await connectOwnedInspector(port);
    const identity = await client.evaluate('({pid:process.pid,execPath:process.execPath,electron:process.versions.electron})');
    expect(identity.pid).toBe(child.pid);
    expect(identity.electron).toBeUndefined();
    expect(assertOwnedInspectorListener(child.pid, port)).toBe(true);
    await client.close();
    client = undefined;
    await expect(
      createOwnedWindowController({
        port,
        pid: child.pid,
        executable: process.env.LILKA_HARNESS_NODE_PATH,
        rendererUrl: 'file:///owned',
        supervisor: { snapshot: async () => [{ pid: child.pid, role: 'electron-main', startTime: 'fixture-live' }] },
      }),
    ).rejects.toThrow('foreign main');
  } finally {
    await client?.close();
    child.kill('SIGTERM');
    await exited;
    await unlink(script);
  }
}, 20000);
