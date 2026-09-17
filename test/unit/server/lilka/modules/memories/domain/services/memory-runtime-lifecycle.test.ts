import { expect, it, spyOn } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { MemoryStorePathService } from '@/server/lilka/memories/domain/services/memory-store-path.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

// Mock transports still need a verifiably exited process identity. Do not weaken
// the production shutdown guard merely because these tests skip actual startup.
const exitedFixturePid = spawnSync(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' }).pid;

it('retains an unverified PID when transport close happens before handshake publication', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-memory-early-close-'));
  const connect = spyOn(Client.prototype, 'connect').mockImplementation(async (_transport) => {
    // No subprocess is launched. A live identity simulates close returning
    // before exit; the production verifier only probes it with signal zero.
    Object.defineProperty(_transport, 'pid', { value: process.pid });
    await _transport.close();
  });
  const gateway = new ScopedMemoryMcpGateway(
    { info() {} } as any,
    new MemoryStorePathService(join(root, 'users'), join(root, 'projects')),
    { resolveInstalled: () => ({ command: '/usr/bin/true', installRoot: '/usr/bin', version: 'early-close-fixture' }) } as any,
    new MemoryMcpToolPolicyService(),
  );
  const input = { backend: 'operational', scope: { type: 'project', id: 'owned' }, project: { id: 'owned', localFolderPath: root }, access: ['read'] } as any;
  try {
    await expect(gateway.listTools(input)).rejects.toThrow('still running');
    expect((gateway as any).clients.size).toBe(0);
    expect((gateway as any).unverifiedExits.get('operational:project:owned')).toBe(process.pid);
    await expect(gateway.listTools(input)).rejects.toThrow('still running');
    expect(connect).toHaveBeenCalledTimes(1);
  } finally {
    connect.mockRestore();
    // Test-only simulated PID belongs to this runner; there is no child to stop.
    (gateway as any).unverifiedExits.clear();
    await gateway.onModuleDestroy();
    await rm(root, { recursive: true, force: true });
  }
});

it('evicts a closed runtime and reconnects on demand without letting an old close evict its replacement', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-memory-lifecycle-'));
  const clients: Client[] = [];
  const connect = spyOn(Client.prototype, 'connect').mockImplementation(async function (this: Client, transport) {
    Object.defineProperty(transport, 'pid', { value: exitedFixturePid });
    clients.push(this);
  });
  const list = spyOn(Client.prototype, 'listTools').mockImplementation(async () => ({ tools: [] }));
  const gateway = new ScopedMemoryMcpGateway(
    { info() {} } as any,
    new MemoryStorePathService(join(root, 'users'), join(root, 'projects')),
    { resolveInstalled: () => ({ command: '/usr/bin/true', installRoot: '/usr/bin', version: 'isolated-transport' }) } as any,
    new MemoryMcpToolPolicyService(),
  );
  const input = {
    backend: 'operational',
    scope: { type: 'project', id: 'owned-project' },
    project: { id: 'owned-project', localFolderPath: root },
    access: ['read'],
  } as any;
  try {
    await gateway.listTools(input);
    expect((await gateway.status(input)).status).toBe('ready');
    const oldClose = clients[0]!.onclose;
    oldClose?.();
    expect((await gateway.status(input)).status).toBe('stopped');
    await gateway.listTools(input);
    expect(clients).toHaveLength(2);
    oldClose?.();
    expect((await gateway.status(input)).status).toBe('ready');
    await gateway.listTools(input);
    expect(clients).toHaveLength(2);
  } finally {
    await gateway.onModuleDestroy();
    connect.mockRestore();
    list.mockRestore();
    await rm(root, { recursive: true, force: true });
  }
});

it('drains runtime diagnostics so a real child can finish connecting and closing', async () => {
  const { writeFile, readFile, chmod } = await import('node:fs/promises');
  const root = await mkdtemp(join(tmpdir(), 'lilka-memory-stderr-'));
  const command = join(root, 'runtime.mjs');
  const pidFile = join(root, 'projects', 'owned-project', 'ai-memory', 'pid');
  await (await import('node:fs/promises')).mkdir(join(root, 'projects', 'owned-project', 'ai-memory'), { recursive: true });
  await writeFile(
    command,
    `#!/usr/bin/python3
import json, os, sys
with open(${JSON.stringify(pidFile)}, 'w') as f: f.write(str(os.getpid()))
for i in range(128):
 sys.stderr.write('diagnostic ' * 4096)
 sys.stderr.flush()
for line in sys.stdin:
 m = json.loads(line)
 if 'id' not in m: continue
 result = {'protocolVersion':'2024-11-05','capabilities':{'tools':{}},'serverInfo':{'name':'owned-runtime','version':'1'}} if m.get('method') == 'initialize' else {'tools':[]}
 print(json.dumps({'jsonrpc':'2.0','id':m['id'],'result':result}), flush=True)
`,
  );
  await chmod(command, 0o700);
  const gateway = new ScopedMemoryMcpGateway(
    { info() {} } as any,
    new MemoryStorePathService(join(root, 'users'), join(root, 'projects')),
    { resolveInstalled: () => ({ command, installRoot: root, version: 'owned-process' }) } as any,
    new MemoryMcpToolPolicyService(),
  );
  const input = {
    backend: 'operational',
    scope: { type: 'project', id: 'owned-project' },
    project: { id: 'owned-project', localFolderPath: root },
    access: ['read'],
  } as any;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const operation = gateway.listTools(input);
  try {
    await Promise.race([
      operation,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Diagnostic backpressure blocked MCP initialization')), 4000);
      }),
    ]);
    expect((await gateway.status(input)).status).toBe('ready');
    const pid = Number(await readFile(pidFile, 'utf8'));
    process.kill(pid, 'SIGKILL');
    for (let i = 0; i < 30 && (await gateway.status(input)).status !== 'stopped'; i++) await new Promise((resolve) => setTimeout(resolve, 20));
    expect((await gateway.status(input)).status).toBe('stopped');
  } finally {
    clearTimeout(timer);
    const pid = Number(await readFile(pidFile, 'utf8').catch(() => '0'));
    if (pid > 0) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {}
    }
    await operation.catch(() => {});
    await gateway.onModuleDestroy();
    await rm(root, { recursive: true, force: true });
  }
});

for (const pending of [false, true])
  it(`rebinds a changed project folder when the previous connection is ${pending ? 'pending' : 'ready'}`, async () => {
    const { mkdir } = await import('node:fs/promises');
    const root = await mkdtemp(join(tmpdir(), 'lilka-memory-rebind-'));
    await mkdir(join(root, 'a'));
    await mkdir(join(root, 'b'));
    const clients: Client[] = [],
      closed: Client[] = [];
    let release!: () => void, entered!: () => void;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    const connecting = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const connect = spyOn(Client.prototype, 'connect').mockImplementation(async function (this: Client, transport) {
      Object.defineProperty(transport, 'pid', { value: exitedFixturePid });
      clients.push(this);
      entered();
      if (pending && clients.length === 1) await barrier;
    });
    const close = spyOn(Client.prototype, 'close').mockImplementation(async function (this: Client) {
      closed.push(this);
    });
    const list = spyOn(Client.prototype, 'listTools').mockImplementation(async () => ({ tools: [] }));
    const gateway = new ScopedMemoryMcpGateway(
      { info() {} } as any,
      new MemoryStorePathService(join(root, 'users'), join(root, 'projects')),
      { resolveInstalled: () => ({ command: '/usr/bin/true', installRoot: '/usr/bin', version: 'owned-transport' }) } as any,
      new MemoryMcpToolPolicyService(),
    );
    const a = {
      backend: 'operational',
      scope: { type: 'project', id: 'owned' },
      project: { id: 'owned', localFolderPath: join(root, 'a') },
      access: ['read'],
    } as any;
    const b = { ...a, project: { ...a.project, localFolderPath: join(root, 'b') } };
    let first: Promise<unknown> | undefined, second: Promise<unknown> | undefined;
    try {
      first = gateway.listTools(a);
      await connecting;
      if (!pending) await first;
      expect((await gateway.status(b)).status).toBe('stopped');
      second = gateway.listTools(b);
      release();
      await Promise.all([first, second]);
      expect(clients).toHaveLength(2);
      expect(closed).toContain(clients[0]!);
      expect((await gateway.status(b)).dataDir).toBe(join(root, 'projects', 'owned', 'ai-memory'));
      expect((await gateway.status(b)).wikiRoot).toBe(join(root, 'b', '.agents', 'memories'));
      expect((await gateway.status(b)).status).toBe('ready');
      expect((await gateway.status(a)).status).toBe('stopped');
    } finally {
      release();
      await Promise.allSettled([first, second]);
      await gateway.onModuleDestroy();
      connect.mockRestore();
      close.mockRestore();
      list.mockRestore();
      await rm(root, { recursive: true, force: true });
    }
  });

for (const phase of ['initialize', 'handshake'] as const)
  for (const action of ['disconnect', 'shutdown'] as const) {
    it.skipIf(!['darwin', 'linux'].includes(process.platform))(
      `cancels a real pending ${phase} during ${action} and waits for process exit`,
      async () => {
        const { mkdir, writeFile, readFile, chmod, symlink } = await import('node:fs/promises');
        const root = await mkdtemp(join(tmpdir(), 'lilka-memory-cancel-'));
        const installRoot = join(root, 'runtime'),
          projectRoot = join(root, 'project');
        await mkdir(join(installRoot, 'bin'), { recursive: true });
        await mkdir(projectRoot);
        await symlink('/usr/bin/python3', join(installRoot, 'bin', 'python'));
        const command = join(installRoot, 'runtime.py'),
          fast = join(installRoot, 'fast');
        // This fixture exercises generic transport cancellation, not MemPalace model
        // provisioning. Preinitialize the operational store for the handshake case.
        const backend = 'operational';
        const storeRoot = join(root, 'projects', 'owned', 'ai-memory');
        if (phase === 'handshake') {
          await mkdir(storeRoot, { recursive: true });
          await writeFile(join(storeRoot, 'config.toml'), '# owned configuration\n');
        }
        const pidFile = join(storeRoot, 'pid');
        await writeFile(
          command,
          `#!/usr/bin/python3
import json,os,signal,sys,time
with open(${JSON.stringify(pidFile)},'w') as f:f.write(str(os.getpid()))
fast=os.path.exists(${JSON.stringify(fast)})
if sys.argv[-1]=='init':
 if not fast:
  signal.signal(signal.SIGTERM,signal.SIG_IGN)
  sys.stderr.write('owned diagnostic ' * 16384);sys.stderr.flush()
  time.sleep(60)
 with open(os.path.join(sys.argv[sys.argv.index('--data-dir')+1],'config.toml'),'w') as f:f.write('# owned configuration\\n')
 sys.exit(0)
if not fast:time.sleep(0.25)
for line in sys.stdin:
 m=json.loads(line)
 if 'id' not in m:continue
 result={'protocolVersion':'2024-11-05','capabilities':{'tools':{}},'serverInfo':{'name':'owned-cancel','version':'1'}} if m.get('method')=='initialize' else {'tools':[]}
 print(json.dumps({'jsonrpc':'2.0','id':m['id'],'result':result}),flush=True)
`,
        );
        await chmod(command, 0o700);
        const gateway = new ScopedMemoryMcpGateway(
          { info() {} } as any,
          new MemoryStorePathService(join(root, 'users'), join(root, 'projects')),
          { resolveInstalled: () => ({ backend, command, installRoot, version: 'owned-cancel' }) } as any,
          new MemoryMcpToolPolicyService(),
        );
        const input = { backend, scope: { type: 'project', id: 'owned' }, project: { id: 'owned', localFolderPath: projectRoot }, access: ['read'] } as any;
        const operation = gateway.listTools(input).then(
          () => ({ rejected: false }),
          () => ({ rejected: true }),
        );
        let pid = 0;
        try {
          for (let attempt = 0; attempt < 100; attempt++) {
            pid = Number(await readFile(pidFile, 'utf8').catch(() => '0'));
            if (pid) break;
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
          expect(pid).toBeGreaterThan(0);
          const started = Date.now();
          if (action === 'shutdown') await gateway.onModuleDestroy();
          else await gateway.disconnect(`${backend}:project:owned`);
          expect(Date.now() - started).toBeLessThan(4000);
          expect((await operation).rejected).toBe(true);
          expect(() => process.kill(pid, 0)).toThrow();
          expect((gateway as any).unverifiedExits.size).toBe(0);
          expect((await gateway.status(input)).status).toBe('stopped');
          if (action === 'shutdown') await expect(gateway.listTools(input)).rejects.toThrow('shutting down');
          else {
            await writeFile(fast, 'ready');
            expect(await gateway.listTools(input)).toEqual([]);
            expect((await gateway.status(input)).status).toBe('ready');
          }
        } finally {
          await gateway.onModuleDestroy();
          await operation;
          const lastPid = Number(await readFile(pidFile, 'utf8').catch(() => '0'));
          if (lastPid > 0) {
            try {
              process.kill(lastPid, 'SIGKILL');
            } catch {}
          }
          await rm(root, { recursive: true, force: true });
        }
      },
      15000,
    );
  }

it.skipIf(!['darwin', 'linux'].includes(process.platform))(
  'times out a real unresponsive initializer and reaps it after SIGTERM is ignored',
  async () => {
    const { mkdir, writeFile, readFile, chmod } = await import('node:fs/promises');
    const root = await mkdtemp(join(tmpdir(), 'lilka-memory-init-timeout-'));
    const projectRoot = join(root, 'project');
    await mkdir(projectRoot);
    const command = join(root, 'runtime.py'),
      pidFile = join(root, 'projects', 'owned-timeout', 'ai-memory', 'pid');
    await writeFile(
      command,
      `#!/usr/bin/python3
import os,signal,sys,time
signal.signal(signal.SIGTERM,signal.SIG_IGN)
with open(${JSON.stringify(pidFile)},'w') as f:f.write(str(os.getpid()))
sys.stderr.write('owned diagnostic ' * 16384);sys.stderr.flush()
time.sleep(60)
`,
    );
    await chmod(command, 0o700);
    const gateway = new ScopedMemoryMcpGateway(
      { info() {} } as any,
      new MemoryStorePathService(join(root, 'users'), join(root, 'projects')),
      { resolveInstalled: () => ({ backend: 'operational', command, installRoot: root, version: 'owned-timeout' }) } as any,
      new MemoryMcpToolPolicyService(),
    );
    const input = {
      backend: 'operational',
      scope: { type: 'project', id: 'owned-timeout' },
      project: { id: 'owned-timeout', localFolderPath: projectRoot },
      access: ['read'],
    } as any;
    try {
      const started = Date.now();
      await expect(gateway.listTools(input)).rejects.toThrow('Memory initialization timed out after 30000 ms');
      expect(Date.now() - started).toBeLessThan(35000);
      const pid = Number(await readFile(pidFile, 'utf8'));
      expect(() => process.kill(pid, 0)).toThrow();
      expect((await gateway.status(input)).status).toBe('stopped');
    } finally {
      await gateway.onModuleDestroy();
      const pid = Number(await readFile(pidFile, 'utf8').catch(() => '0'));
      if (pid > 0) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {}
      }
      await rm(root, { recursive: true, force: true });
    }
  },
  45000,
);
