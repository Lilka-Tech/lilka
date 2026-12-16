import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { NativeMemoryProjectionService } from '@/server/lilka/memories/domain/services/native-memory-projection.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

it('exports native Markdown without SQLite, indexes or provider Git metadata', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-native-export-'));
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    const store = new NativeMemoryStoreService(db),
      projection = new NativeMemoryProjectionService(store);
    const id = randomUUID();
    const input = {
      backend: MemoryBackendKind.OPERATIONAL,
      scope: { type: MemoryStoreScopeType.PROJECT, id },
      project: { id, localFolderPath: root, harnessSharingEnabled: true },
    };
    await store.write(input, { path: 'memory.md', body: 'Principal' });
    await store.write(input, { path: 'rules/auth.md', body: 'Rotate tokens' });
    const gateway = new ScopedMemoryMcpGateway(store, projection, new MemoryMcpToolPolicyService(), { migrate: async () => ({ conflicts: 0 }) } as any);
    const result = await gateway.exportProjectMemory(input);
    expect(result.files).toBe(2);
    expect(result.portableRoot).toBe(join(await realpath(root), '.agents', 'memories'));
    expect(await readFile(join(result.portableRoot, 'rules/auth.md'), 'utf8')).toContain('Rotate tokens');
    await expect(readFile(join(result.portableRoot, 'memory.sqlite'))).rejects.toThrow();
  } finally {
    await db.destroy();
    await rm(root, { recursive: true, force: true });
  }
});

it('projects user memory into ~/.agents/memories (via LILKA_AGENTS_HOME) rather than ~/.config/lilkatech', async () => {
  const agentsHome = await mkdtemp(join(tmpdir(), 'lilka-user-agents-home-'));
  const dataDir = await mkdtemp(join(tmpdir(), 'lilka-data-dir-only-'));
  const previousAgentsHome = process.env.LILKA_AGENTS_HOME;
  const previousDataDir = process.env.LILKA_DATA_DIR;
  const db = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
  try {
    process.env.LILKA_AGENTS_HOME = agentsHome;
    process.env.LILKA_DATA_DIR = dataDir;
    const store = new NativeMemoryStoreService(db);
    const projection = new NativeMemoryProjectionService(store);
    const userInput = {
      backend: MemoryBackendKind.OPERATIONAL,
      scope: { type: MemoryStoreScopeType.USER, id: randomUUID() },
    };
    await store.write(userInput, { path: 'memory.md', body: 'User preference in ~/.agents/memories' });
    const status = await projection.reconcile(userInput);
    expect(status.root).toBe(join(agentsHome, 'memories'));
    expect(await readFile(join(agentsHome, 'memories', 'memory.md'), 'utf8')).toContain('User preference in ~/.agents/memories');
  } finally {
    if (previousAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
    else process.env.LILKA_AGENTS_HOME = previousAgentsHome;
    if (previousDataDir === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previousDataDir;
    await db.destroy();
    await rm(agentsHome, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});
