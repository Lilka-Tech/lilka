import 'reflect-metadata';
import { afterEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { KnowledgePortableService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-portable.service';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { NativeMemoryProjectionService } from '@/server/lilka/memories/domain/services/native-memory-projection.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { cleanupLegacyAgentsSdkArtifacts, migrateDotAgentsPluralDirs, migrateDotAgentsPluralDirsSync } from '@/server/shared/dotagents';

const tempDirs: string[] = [];

async function makeTemp(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe('migrateDotAgentsPluralDirs', () => {
  it('atomically renames legacy memory/ and knowledge/ directories when plural targets do not exist', async () => {
    const agentsRoot = await makeTemp('dotagents-plural-fast-');
    await mkdir(join(agentsRoot, 'memory', 'domains', 'auth'), { recursive: true });
    await writeFile(join(agentsRoot, 'memory', 'memory.md'), '# Principal\n', 'utf8');
    await writeFile(join(agentsRoot, 'memory', 'domains', 'auth', 'overview.md'), '# Auth\n', 'utf8');
    await mkdir(join(agentsRoot, 'knowledge', 'uploads'), { recursive: true });
    await writeFile(join(agentsRoot, 'knowledge', 'uploads', 'spec.md'), '# Spec\n', 'utf8');

    const result = await migrateDotAgentsPluralDirs(agentsRoot);
    expect(result.migrated).toEqual(['memory->memories', 'knowledge->knowledges']);
    expect(existsSync(join(agentsRoot, 'memory'))).toBe(false);
    expect(existsSync(join(agentsRoot, 'knowledge'))).toBe(false);
    expect(await readFile(join(agentsRoot, 'memories', 'memory.md'), 'utf8')).toBe('# Principal\n');
    expect(await readFile(join(agentsRoot, 'memories', 'domains', 'auth', 'overview.md'), 'utf8')).toBe('# Auth\n');
    expect(await readFile(join(agentsRoot, 'knowledges', 'uploads', 'spec.md'), 'utf8')).toBe('# Spec\n');
  });

  it('recursively merges colliding subdirectories without losing files and preserves distinct conflicts as .migrated-backup', async () => {
    const agentsRoot = await makeTemp('dotagents-plural-merge-');
    // Legacy tree
    await mkdir(join(agentsRoot, 'memory', 'domains', 'auth'), { recursive: true });
    await mkdir(join(agentsRoot, 'memory', 'facts'), { recursive: true });
    await writeFile(join(agentsRoot, 'memory', 'domains', 'auth', 'legacy-only.md'), 'legacy only rule\n', 'utf8');
    await writeFile(join(agentsRoot, 'memory', 'domains', 'auth', 'same.md'), 'identical bytes\n', 'utf8');
    await writeFile(join(agentsRoot, 'memory', 'domains', 'auth', 'replace-blank.md'), 'real legacy content\n', 'utf8');
    await writeFile(join(agentsRoot, 'memory', 'domains', 'auth', 'conflict.md'), 'legacy version\n', 'utf8');
    await writeFile(join(agentsRoot, 'memory', 'facts', '2026-12-16.md'), '[10:00:00] fact\n', 'utf8');

    // Existing plural tree with colliding directory and files
    await mkdir(join(agentsRoot, 'memories', 'domains', 'auth'), { recursive: true });
    await writeFile(join(agentsRoot, 'memories', 'domains', 'auth', 'target-only.md'), 'target only rule\n', 'utf8');
    await writeFile(join(agentsRoot, 'memories', 'domains', 'auth', 'same.md'), 'identical bytes\n', 'utf8');
    await writeFile(join(agentsRoot, 'memories', 'domains', 'auth', 'replace-blank.md'), '   \n\t\n', 'utf8');
    await writeFile(join(agentsRoot, 'memories', 'domains', 'auth', 'conflict.md'), 'target version\n', 'utf8');

    const result = await migrateDotAgentsPluralDirs(agentsRoot);
    expect(result.migrated).toEqual(['memory->memories']);
    expect(existsSync(join(agentsRoot, 'memory'))).toBe(false);

    // Every single file preserved, zero data loss!
    expect(await readFile(join(agentsRoot, 'memories', 'domains', 'auth', 'legacy-only.md'), 'utf8')).toBe('legacy only rule\n');
    expect(await readFile(join(agentsRoot, 'memories', 'domains', 'auth', 'target-only.md'), 'utf8')).toBe('target only rule\n');
    expect(await readFile(join(agentsRoot, 'memories', 'domains', 'auth', 'same.md'), 'utf8')).toBe('identical bytes\n');
    expect(await readFile(join(agentsRoot, 'memories', 'domains', 'auth', 'replace-blank.md'), 'utf8')).toBe('real legacy content\n');
    expect(await readFile(join(agentsRoot, 'memories', 'domains', 'auth', 'conflict.md'), 'utf8')).toBe('target version\n');
    expect(await readFile(join(agentsRoot, 'memories', 'domains', 'auth', 'conflict.migrated-backup.md'), 'utf8')).toBe('legacy version\n');
    expect(await readFile(join(agentsRoot, 'memories', 'facts', '2026-12-16.md'), 'utf8')).toBe('[10:00:00] fact\n');

    // A second distinct conflict allocates -2 instead of clobbering the first backup
    await mkdir(join(agentsRoot, 'memory', 'domains', 'auth'), { recursive: true });
    await writeFile(join(agentsRoot, 'memory', 'domains', 'auth', 'conflict.md'), 'third distinct version\n', 'utf8');
    await migrateDotAgentsPluralDirs(agentsRoot);
    expect(await readFile(join(agentsRoot, 'memories', 'domains', 'auth', 'conflict.migrated-backup.md'), 'utf8')).toBe('legacy version\n');
    expect(await readFile(join(agentsRoot, 'memories', 'domains', 'auth', 'conflict.migrated-backup-2.md'), 'utf8')).toBe('third distinct version\n');
    expect(existsSync(join(agentsRoot, 'memory'))).toBe(false);
  });

  it('never follows or deletes symlinked legacy directories', async () => {
    const sandbox = await makeTemp('dotagents-plural-symlink-');
    const agentsRoot = join(sandbox, '.agents');
    const outside = join(sandbox, 'outside-memory');
    await mkdir(agentsRoot, { recursive: true });
    await mkdir(outside, { recursive: true });
    await writeFile(join(outside, 'secret.md'), 'stay untouched', 'utf8');
    await symlink(outside, join(agentsRoot, 'memory'));

    const result = await migrateDotAgentsPluralDirs(agentsRoot);
    expect(result.migrated).toEqual([]);
    expect(existsSync(join(outside, 'secret.md'))).toBe(true);
    expect(existsSync(join(agentsRoot, 'memories'))).toBe(false);
  });

  it('supports synchronous migration with the same zero-data-loss guarantees', async () => {
    const agentsRoot = await makeTemp('dotagents-plural-sync-');
    await mkdir(join(agentsRoot, 'knowledge', 'docs'), { recursive: true });
    await mkdir(join(agentsRoot, 'knowledges', 'docs'), { recursive: true });
    await writeFile(join(agentsRoot, 'knowledge', 'docs', 'guide.md'), 'legacy guide', 'utf8');
    await writeFile(join(agentsRoot, 'knowledges', 'docs', 'guide.md'), 'current guide', 'utf8');

    const result = migrateDotAgentsPluralDirsSync(agentsRoot);
    expect(result.migrated).toEqual(['knowledge->knowledges']);
    expect(existsSync(join(agentsRoot, 'knowledge'))).toBe(false);
    expect(await readFile(join(agentsRoot, 'knowledges', 'docs', 'guide.md'), 'utf8')).toBe('current guide');
    expect(await readFile(join(agentsRoot, 'knowledges', 'docs', 'guide.migrated-backup.md'), 'utf8')).toBe('legacy guide');
  });
});

describe('cleanupLegacyAgentsSdkArtifacts', () => {
  it('removes only Lilka-generated .sdk/, node_modules/ (with .deps-digest), ./.sdk/ tsconfig.json, and .sdk/ gitignore line', async () => {
    const root = await makeTemp('dotagents-cleanup-lilka-');
    await mkdir(join(root, '.sdk'), { recursive: true });
    await writeFile(join(root, '.sdk', 'index.ts'), 'export {};\n', 'utf8');
    await mkdir(join(root, 'node_modules', 'zod'), { recursive: true });
    await writeFile(join(root, 'node_modules', '.deps-digest'), 'deadbeef\n', 'utf8');
    await writeFile(join(root, 'tsconfig.json'), JSON.stringify({ compilerOptions: { paths: { '@dotagents/sdk': ['./.sdk/index.ts'] } } }), 'utf8');
    await writeFile(join(root, '.gitignore'), '.sdk/\n.env\n.env.*\n', 'utf8');

    const result = await cleanupLegacyAgentsSdkArtifacts(root);
    expect(result.removed).toEqual(['.sdk', 'node_modules', 'tsconfig.json', '.gitignore:.sdk/']);
    expect(existsSync(join(root, '.sdk'))).toBe(false);
    expect(existsSync(join(root, 'node_modules'))).toBe(false);
    expect(existsSync(join(root, 'tsconfig.json'))).toBe(false);
    expect(await readFile(join(root, '.gitignore'), 'utf8')).toBe('.env\n.env.*\n');
  });

  it('preserves user-owned node_modules/ (without .deps-digest) and custom tsconfig.json (without ./.sdk/)', async () => {
    const root = await makeTemp('dotagents-cleanup-user-');
    await mkdir(join(root, 'node_modules', 'custom-pkg'), { recursive: true });
    await writeFile(join(root, 'node_modules', 'custom-pkg', 'index.js'), 'module.exports = 1;\n', 'utf8');
    await writeFile(join(root, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true } }), 'utf8');
    await writeFile(join(root, '.gitignore'), '.sdk/\n', 'utf8');

    const result = await cleanupLegacyAgentsSdkArtifacts(root);
    expect(result.removed).toEqual(['.gitignore:.sdk/']);
    expect(existsSync(join(root, 'node_modules', 'custom-pkg', 'index.js'))).toBe(true);
    expect(existsSync(join(root, 'tsconfig.json'))).toBe(true);
    // .gitignore that only contained .sdk/ is cleanly removed
    expect(existsSync(join(root, '.gitignore'))).toBe(false);
  });
});

describe('SQLite path migration for pluralized .agents directories', () => {
  it('migrates native_memory_projection.root rows from /.agents/memory to /.agents/memories keeping checkpoints intact', async () => {
    const projectDir = await makeTemp('dotagents-sqlite-proj-');
    const canonicalProjectDir = await realpath(projectDir);
    const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      const store = new NativeMemoryStoreService(db);
      const projection = new NativeMemoryProjectionService(store);
      await store.initialize();
      const projectId = randomUUID();
      const input = {
        backend: MemoryBackendKind.OPERATIONAL,
        scope: { type: MemoryStoreScopeType.PROJECT, id: projectId },
        project: { id: projectId, localFolderPath: canonicalProjectDir, harnessSharingEnabled: true },
      };

      const record = await store.write(input, { path: 'memory.md', body: 'Existing durable memory' });
      const legacyRoot = join(canonicalProjectDir, '.agents', 'memory');
      await mkdir(legacyRoot, { recursive: true });
      const encoded = `<!-- lilka-memory-v1 ${JSON.stringify({ id: record.id, title: '', createdAt: record.createdAt, updatedAt: record.updatedAt, deleted: false })} -->\n\nExisting durable memory\n`;
      await writeFile(join(legacyRoot, 'memory.md'), encoded, 'utf8');
      await db.query('INSERT INTO native_memory_projection VALUES (?,?,?,?,?,?)', [`project:${projectId}`, legacyRoot, 'memory.md', encoded, null, null]);

      const status = await projection.reconcile(input);
      expect(status.root).toBe(join(canonicalProjectDir, '.agents', 'memories'));
      expect(status.conflicts).toEqual([]);
      expect(status.errors).toEqual([]);
      expect(existsSync(legacyRoot)).toBe(false);
      expect(existsSync(join(canonicalProjectDir, '.agents', 'memories', 'memory.md'))).toBe(true);

      const rows = (await db.query('SELECT root, path FROM native_memory_projection WHERE scope=? AND path=?', [
        `project:${projectId}`,
        'memory.md',
      ])) as Array<{
        root: string;
        path: string;
      }>;
      expect(rows).toEqual([{ root: join(canonicalProjectDir, '.agents', 'memories'), path: 'memory.md' }]);
    } finally {
      await db.destroy();
    }
  });

  it('migrates knowledge_source_entity.uri rows from /.agents/knowledge/uploads/ to /.agents/knowledges/uploads/', async () => {
    const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    try {
      await db.query('CREATE TABLE knowledge_source_entity (id TEXT PRIMARY KEY, uri TEXT)');
      await db.query('INSERT INTO knowledge_source_entity (id, uri) VALUES (?, ?)', ['src-1', '/repo/.agents/knowledge/uploads/lab-1/123-spec.pdf']);
      await db.query('INSERT INTO knowledge_source_entity (id, uri) VALUES (?, ?)', ['src-2', 'https://example.com/docs']);

      const service = new KnowledgePortableService(db, {} as never, { hasActiveProcessing: () => false } as never, {} as never);
      await service.onModuleInit();

      const rows = (await db.query('SELECT id, uri FROM knowledge_source_entity ORDER BY id')) as Array<{ id: string; uri: string }>;
      expect(rows).toEqual([
        { id: 'src-1', uri: '/repo/.agents/knowledges/uploads/lab-1/123-spec.pdf' },
        { id: 'src-2', uri: 'https://example.com/docs' },
      ]);
    } finally {
      await db.destroy();
    }
  });
});
