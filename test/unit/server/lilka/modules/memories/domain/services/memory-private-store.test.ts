import { expect, it } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { MemoryStorePathService } from '@/server/lilka/memories/domain/services/memory-store-path.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

function newGateway(root: string, projects?: unknown) {
  return new ScopedMemoryMcpGateway(
    { info() {}, warn() {} } as any,
    new MemoryStorePathService(join(root, 'users'), join(root, 'runtime-projects')),
    { resolveInstalled: () => ({ command: process.execPath, installRoot: root, version: 'isolated-transport' }) } as any,
    new MemoryMcpToolPolicyService(),
    projects as any,
  );
}

it('exports ai-memory Markdown to the portable wiki while runtime indexes stay local', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-memory-export-'));
  const store = join(root, 'runtime-projects', 'project-a', 'ai-memory');
  await mkdir(join(store, 'wiki', 'rules'), { recursive: true });
  await mkdir(join(root, '.agents'), { recursive: true });
  await mkdir(join(store, 'db'), { recursive: true });
  // Source of truth (markdown) + a rebuildable binary index + the embedded wiki git repo.
  await writeFile(join(store, 'config.toml'), 'workspace = "lilka"\n');
  await writeFile(join(store, 'wiki', 'rules', 'auth.md'), '# Always rotate tokens\n');
  await writeFile(join(store, 'db', 'memory.sqlite'), 'BINARY_INDEX');
  execFileSync('git', ['init', '-q', '--initial-branch', 'main', join(store, 'wiki')], { stdio: 'ignore' });
  execFileSync('git', ['init', '-q', '--initial-branch', 'main', root], { stdio: 'ignore' });

  const gateway = newGateway(root);
  try {
    // Write the runtime .gitignore (as open() does) then export under the stopped-store lease.
    await (gateway as any).ignoreRuntimeProjectMemoryArtifacts(store);
    const result = await gateway.exportProjectMemory({
      backend: 'operational',
      scope: { type: 'project', id: 'project-a' },
      project: { id: 'project-a', localFolderPath: root },
    } as any);
    expect(result.files).toBe(1);
    expect(result.mode).toBe('stopped-store-bridge');
    expect(result.portableRoot).toBe(join(root, '.agents', 'memories'));

    const exported = await readFile(join(root, '.agents', 'memories', 'rules', 'auth.md'), 'utf8');
    expect(exported).toBe('# Always rotate tokens\n');

    // git add must NOT fail (no embedded-repo error) and must track the shared export.
    execFileSync('git', ['-C', root, 'add', '-A'], { stdio: 'pipe' });
    const tracked = execFileSync('git', ['-C', root, 'ls-files'], { encoding: 'utf8' });
    expect(tracked).toContain('.agents/memories/rules/auth.md');

    // Runtime store dir (with its embedded git + binary index) is ignored.
    const runtimeIgnored = spawnSync('git', ['-C', root, 'check-ignore', join(store, 'db', 'memory.sqlite')], { encoding: 'utf8' });
    expect(runtimeIgnored.status).toBe(0);
    expect(tracked).not.toContain('runtime-projects/project-a/ai-memory/');
  } finally {
    await gateway.onModuleDestroy();
    await rm(root, { recursive: true, force: true });
  }
});

it('imports source-of-truth text from a shared export when the runtime store is absent', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-memory-import-'));
  const shared = join(root, '.agents', 'memories', 'investigative', '.mempalace', 'wal');
  await mkdir(shared, { recursive: true });
  await writeFile(join(shared, 'write_log.jsonl'), '{"operation":"add_drawer","params":{"drawer_id":"drawer_x"}}\n');

  const gateway = newGateway(root);
  try {
    const target = {
      backend: 'investigative',
      scope: { type: 'project', id: 'project-a' },
      project: { id: 'project-a', localFolderPath: root },
    } as any;
    const result = await gateway.importProjectMemory(target);
    expect(result.files).toBe(1);
    expect(result.mode).toBe('stopped-store-bridge');
    expect(result.portableRoot).toBe(join(root, '.agents', 'memories', 'investigative'));
    const restored = await readFile(join(root, 'runtime-projects', 'project-a', 'mempalace', '.mempalace', 'wal', 'write_log.jsonl'), 'utf8');
    expect(restored).toContain('drawer_x');
  } finally {
    await gateway.onModuleDestroy();
    await rm(root, { recursive: true, force: true });
  }
});

it('import is a no-op when no shared export exists', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-memory-import-noop-'));
  await mkdir(join(root, '.agents', 'memories'), { recursive: true });
  const gateway = newGateway(root);
  try {
    const result = await gateway.importProjectMemory({
      backend: 'operational',
      scope: { type: 'project', id: 'project-a' },
      project: { id: 'project-a', localFolderPath: root },
    } as any);
    expect(result.files).toBe(0);
  } finally {
    await gateway.onModuleDestroy();
    await rm(root, { recursive: true, force: true });
  }
});

it('prepares shared project stores at bootstrap without creating stores in empty projects', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-memory-bootstrap-'));
  const existing = join(root, 'existing');
  const empty = join(root, 'empty');
  await mkdir(join(root, 'runtime-projects', 'existing', 'mempalace'), { recursive: true });
  await mkdir(empty);
  const gateway = newGateway(root, {
    find: async () => [
      { id: 'existing', localFolderPath: existing },
      { id: 'empty', localFolderPath: empty },
    ],
  });
  try {
    await gateway.onModuleInit();
    const ignore = await readFile(join(root, 'runtime-projects', 'existing', '.gitignore'), 'utf8');
    expect(ignore).toContain('/ai-memory/');
    expect(ignore).toContain('/mempalace/');
    expect(
      await gateway.hasStore({ backend: 'operational', scope: { type: 'project', id: 'empty' }, project: { id: 'empty', localFolderPath: empty } } as any),
    ).toBe(false);
    await expect(readFile(join(root, 'runtime-projects', 'empty', '.gitignore'), 'utf8')).rejects.toThrow();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
