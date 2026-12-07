import { expect, test } from 'bun:test';
import { createServer } from 'node:net';
import { createHarnessEnvironment } from '../runner/environment.mjs';
import { BLOCKED_LOCAL_SERVICE_PORTS } from '../runner/local-endpoints.mjs';
import { createHarnessSupervisor } from '../runner/supervisor.mjs';

test('child environment has no inherited credentials and exclusive writable roots', async () => {
  const parent = { ...process.env, OPENAI_API_KEY: 'sentinel-secret', AWS_SECRET_ACCESS_KEY: 'sentinel-secret' };
  const env = await createHarnessEnvironment({ parent });
  try {
    expect(env.env.OPENAI_API_KEY).toBeUndefined();
    expect(env.env.AWS_SECRET_ACCESS_KEY).toBeUndefined();
    expect(env.env.HOME).not.toBe(process.env.HOME);
    expect(env.env.LILKA_DATA_DIR.startsWith(env.root)).toBe(true);
  } finally {
    await env.cleanup();
  }
});
test('OS policy allows loopback and denies external network and outside writes', async () => {
  if (process.platform !== 'darwin') throw new Error('UNSUPPORTED required isolation gate');
  const env = await createHarnessEnvironment();
  const s = await createHarnessSupervisor({ environment: env });
  try {
    const proof = await s.proveIsolation();
    expect(proof.loopback).toBe(true);
    expect(proof.privateUnix).toBe(true);
    expect(proof.outsideUnixDenied).toBe(true);
    expect(proof.externalDenied).toBe(true);
    expect(proof.outsideWriteDenied).toBe(true);
    expect(proof.envReadDenied).toBe(true);
  } finally {
    await s.close();
    await env.cleanup();
  }
});
test('supervisor rejects root override and closes an owned resistant child', async () => {
  const env = await createHarnessEnvironment();
  const s = await createHarnessSupervisor({ environment: env, graceMs: 100 });
  try {
    expect(() => s.register(process.pid, 'unowned-sentinel')).toThrow('Unowned');
    await expect(s.spawn(process.execPath, ['-e', ''], { env: { HOME: '/tmp' } })).rejects.toThrow('override');
    const child = await s.spawn(process.execPath, ['-e', "process.on('SIGTERM',()=>{});console.log('ready');setInterval(()=>{},1000)"]);
    await new Promise((r) => child.stdout.once('data', r));
    const before = s.snapshot();
    expect(before.some((x) => x.pid === child.pid)).toBe(true);
    await s.close();
    expect(() => process.kill(child.pid, 0)).toThrow();
  } finally {
    await s.close();
    await env.cleanup();
  }
});

test('known local-service port denial prevents even a connection to a live synthetic sentinel', async () => {
  const env = await createHarnessEnvironment();
  const s = await createHarnessSupervisor({ environment: env });
  let server;
  let connections = 0;
  try {
    for (const port of BLOCKED_LOCAL_SERVICE_PORTS) {
      const candidate = createServer((socket) => {
        connections++;
        socket.destroy();
      });
      try {
        await new Promise((resolve, reject) => {
          candidate.once('error', reject);
          candidate.listen(port, '127.0.0.1', resolve);
        });
        server = candidate;
        break;
      } catch (error) {
        candidate.close();
        if (error.code !== 'EADDRINUSE' && error.code !== 'EACCES') throw error;
      }
    }
    if (!server) throw new Error('INCONCLUSIVE: no free inventoried port for the synthetic live denial sentinel');
    const proof = await s.proveIsolation();
    expect(proof.localServicePortsDenied).toEqual([...BLOCKED_LOCAL_SERVICE_PORTS]);
    expect(connections).toBe(0);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    await s.close();
    await env.cleanup();
  }
});
