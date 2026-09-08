import { expect, it, spyOn } from 'bun:test';
import { mkdtemp, mkdir, writeFile, readFile, symlink, rm } from 'node:fs/promises';
import { execFileSync, spawnSync } from 'node:child_process';
const exitedFixturePid = spawnSync(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' }).pid;
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { MemoryStorePathService } from '@/server/lilka/memories/domain/services/memory-store-path.service';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';

for (const hostile of [false, true]) it(hostile ? 'rejects a symlink ignore file without modifying its target' : 'keeps private stores out of the parent Git while preserving independent operational Git', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-memory-private-'));
  const memory = join(root, '.lilka', 'memory');
  await mkdir(memory, { recursive: true });
  execFileSync('git', ['init', '--initial-branch', 'main', root], { stdio: 'ignore' });
  const original = '# existing local policy\n*\n!mempalace/\n!mempalace/chroma.sqlite3\n';
  const external = join(root, 'external-ignore');
  if (hostile) { await writeFile(external, original); await symlink(external, join(memory, '.gitignore')); }
  else await writeFile(join(memory, '.gitignore'), original);
  const connect = spyOn(Client.prototype, 'connect').mockImplementation(async transport => { Object.defineProperty(transport, 'pid', { value: exitedFixturePid }); });
  const list = spyOn(Client.prototype, 'listTools').mockImplementation(async () => ({ tools: [] }));
  const gateway = new ScopedMemoryMcpGateway({ info() {} } as any, new MemoryStorePathService(join(root, 'user')),
    { resolveInstalled: () => ({ command: process.execPath, installRoot: root, version: 'isolated-transport' }) } as any, new MemoryMcpToolPolicyService());
  try {
    const operation = gateway.listTools({ backend: 'investigative', scope: { type: 'project', id: 'project-a' }, project: { id: 'project-a', localFolderPath: root }, access: ['read'] } as any);
    if (hostile) {
      await expect(operation).rejects.toThrow();
      expect(await readFile(external, 'utf8')).toBe(original);
    } else {
      await operation;
      const privateFile = join(memory, 'mempalace', 'chroma.sqlite3');
      await writeFile(privateFile, 'synthetic private memory');
      expect(await readFile(join(memory, '.gitignore'), 'utf8')).toContain(original);
      expect(execFileSync('git', ['-C', root, 'check-ignore', privateFile], { encoding: 'utf8' }).trim()).toBe(privateFile);
      const operational = join(memory, 'ai-memory'); await mkdir(operational);
      execFileSync('git', ['init', '--initial-branch', 'main', operational], { stdio: 'ignore' });
      await writeFile(join(operational, 'page.md'), 'independent operational page');
      expect(execFileSync('git', ['-C', operational, 'ls-files', '--others', '--exclude-standard'], { encoding: 'utf8' })).toContain('page.md');
      expect(execFileSync('git', ['-C', root, 'ls-files', '--others', '--exclude-standard'], { encoding: 'utf8' })).not.toContain('.lilka/memory');
    }
  } finally { await gateway.onModuleDestroy(); connect.mockRestore(); list.mockRestore(); await rm(root, { recursive: true, force: true }); }
});


it('protects existing project stores at bootstrap without creating stores in empty projects', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-memory-bootstrap-'));
  const existing = join(root, 'existing'); const empty = join(root, 'empty');
  await mkdir(join(existing, '.lilka', 'memory', 'mempalace'), { recursive: true });
  await mkdir(empty);
  const gateway = new ScopedMemoryMcpGateway({ info() {}, warn() {} } as any, new MemoryStorePathService(join(root, 'users')), {} as any,
    new MemoryMcpToolPolicyService(), { find: async () => [{ id: 'existing', localFolderPath: existing }, { id: 'empty', localFolderPath: empty }] } as any);
  try {
    await gateway.onModuleInit();
    expect(await readFile(join(existing, '.lilka', 'memory', '.gitignore'), 'utf8')).toBe('*\n');
    expect(await gateway.hasStore({ backend: 'operational', scope: { type: 'project', id: 'empty' }, project: { id: 'empty', localFolderPath: empty } } as any)).toBe(false);
    await expect(readFile(join(empty, '.lilka', 'memory', '.gitignore'), 'utf8')).rejects.toThrow();
    await gateway.onModuleInit();
    expect(await readFile(join(existing, '.lilka', 'memory', '.gitignore'), 'utf8')).toBe('*\n');
  } finally { await rm(root, { recursive: true, force: true }); }
});

it('does not prepare a store through an ancestor replaced after path validation', async () => {
  const { renameSync, symlinkSync } = await import('node:fs');
  const { readdir } = await import('node:fs/promises');
  const root = await mkdtemp(join(tmpdir(), 'lilka-memory-race-'));
  const project = join(root, 'project'), outside = join(root, 'outside');
  await mkdir(join(project, '.lilka'), { recursive: true }); await mkdir(outside);
  const paths = new MemoryStorePathService(join(root, 'users'));
  const resolve = paths.resolveDataDir.bind(paths);
  paths.resolveDataDir = input => {
    const checked = resolve(input);
    renameSync(join(project, '.lilka'), join(project, '.lilka-original'));
    symlinkSync(outside, join(project, '.lilka'));
    return checked;
  };
  const gateway = new ScopedMemoryMcpGateway({ info() {} } as any, paths,
    { resolveInstalled: () => ({ command: process.execPath, installRoot: root, version: 'owned-unused-runtime' }) } as any, new MemoryMcpToolPolicyService());
  try {
    await expect(gateway.listTools({ backend: 'operational', scope: { type: 'project', id: 'owned' }, project: { id: 'owned', localFolderPath: project }, access: ['read'] } as any)).rejects.toThrow();
    expect(await readdir(outside, { recursive: true })).toEqual([]);
  } finally { await gateway.onModuleDestroy(); await rm(root, { recursive: true, force: true }); }
});

it('bootstrap cannot append ignore rules through an ancestor replaced after stat', async () => {
  const { renameSync, symlinkSync } = await import('node:fs');
  const root = await mkdtemp(join(tmpdir(), 'lilka-memory-bootstrap-race-'));
  const project = join(root, 'project'), memory = join(project, '.lilka', 'memory'), outside = join(root, 'outside');
  await mkdir(join(memory, 'ai-memory'), { recursive: true }); await mkdir(outside);
  const external = join(outside, '.gitignore'); await writeFile(external, 'owned sentinel\n');
  const gateway = new ScopedMemoryMcpGateway({ info() {}, warn() {} } as any, new MemoryStorePathService(join(root, 'users')), {} as any,
    new MemoryMcpToolPolicyService(), { find: async () => [{ id: 'owned', localFolderPath: project }] } as any);
  const stat = (gateway as any).safeStat.bind(gateway);
  (gateway as any).safeStat = async (...args: any[]) => {
    const checked = await stat(...args);
    renameSync(memory, memory + '-original'); symlinkSync(outside, memory);
    return checked;
  };
  try {
    await gateway.onModuleInit();
    expect(await readFile(external, 'utf8')).toBe('owned sentinel\n');
  } finally { await gateway.onModuleDestroy(); await rm(root, { recursive: true, force: true }); }
});
