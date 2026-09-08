import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { MemoryRuntimeInstallService } from '@/server/lilka/memories/domain/services/memory-runtime-install.service';
import { MemoryStorePathService } from '@/server/lilka/memories/domain/services/memory-store-path.service';
import { MEM_PALACE_EMBEDDING_ASSET } from '@/server/lilka/memories/domain/services/mempalace-embedding-bootstrap';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

it('distinguishes installed executables from embedding presence without creating assets', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-embedding-readiness-'));
  try {
    const service = new MemoryRuntimeInstallService({} as any, { resolve: () => ({ version: 'fixture', executable: 'provider' }) } as any);
    (service as any).installBase = root;
    const installed = join(root, 'investigative', 'fixture');
    await mkdir(installed, { recursive: true });
    await writeFile(join(installed, 'provider'), 'fixture');
    expect(service.resolveInstalled(MemoryBackendKind.INVESTIGATIVE)?.embeddingAssetsPresent).toBe(false);
    const stores = join(root, 'stores');
    const gateway = new ScopedMemoryMcpGateway({ info() {}, warn() {} } as any, new MemoryStorePathService(stores), service, new MemoryMcpToolPolicyService());
    const input = { backend: MemoryBackendKind.INVESTIGATIVE, scope: { type: MemoryStoreScopeType.USER, id: randomUUID() }, access: ['read'] as const };
    try {
      expect((await gateway.status(input)).status).toBe('degraded');
      await expect(gateway.listTools(input)).rejects.toThrow('embedding assets are missing');
      expect(existsSync(stores)).toBe(false);
    } finally {
      await gateway.onModuleDestroy();
    }
    const assets = join(installed, MEM_PALACE_EMBEDDING_ASSET.directory, 'onnx');
    await mkdir(assets, { recursive: true });
    for (const name of MEM_PALACE_EMBEDDING_ASSET.files) await writeFile(join(assets, name), 'fixture');
    // Presence deliberately does not imply verified hashes; bootstrap checks those.
    expect(service.resolveInstalled(MemoryBackendKind.INVESTIGATIVE)?.embeddingAssetsPresent).toBe(true);
    await writeFile(join(assets, 'model.onnx'), '');
    expect(service.resolveInstalled(MemoryBackendKind.INVESTIGATIVE)?.embeddingAssetsPresent).toBe(false);
    await rm(join(assets, 'model.onnx'));
    await symlink(join(assets, 'config.json'), join(assets, 'model.onnx'));
    expect(service.resolveInstalled(MemoryBackendKind.INVESTIGATIVE)?.embeddingAssetsPresent).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
