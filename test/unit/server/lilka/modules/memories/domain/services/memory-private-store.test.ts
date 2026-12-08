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
