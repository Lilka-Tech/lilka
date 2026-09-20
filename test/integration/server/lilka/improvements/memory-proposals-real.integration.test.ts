import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryProposalTargetService } from '@/server/lilka/improvements/domain/services/memory-proposal-target.service';
import { MemoryBackendKind } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { MemoryRuntimeCatalogService } from '@/server/lilka/memories/domain/services/memory-runtime-catalog.service';
import { MemoryRuntimeInstallService } from '@/server/lilka/memories/domain/services/memory-runtime-install.service';
import { MemoryStorePathService } from '@/server/lilka/memories/domain/services/memory-store-path.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

it('COMP-13/14 applies a reviewed page in a real isolated ai-memory project store, verifies readback and blocks stale overwrite', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-memory-proposal-'));
  const logger = { info() {}, warn() {}, error() {}, debug() {}, trace() {} } as any;
  const runtime = new MemoryRuntimeInstallService(logger, new MemoryRuntimeCatalogService());
  const installed = runtime.resolveInstalled(MemoryBackendKind.OPERATIONAL);
  if (!installed) throw new Error('Real ai-memory is unavailable; this validation is blocked, not simulated');
  const gateway = new ScopedMemoryMcpGateway(
    logger,
    new MemoryStorePathService(join(root, 'users'), join(root, 'projects')),
    runtime,
    new MemoryMcpToolPolicyService(),
  );
  const projectId = randomUUID();
  const service = new MemoryProposalTargetService(
    { execute: async () => [{ project: { id: projectId, name: 'Controlled', localFolderPath: root } }, null] } as any,
    gateway,
  );
  try {
    const path = 'events/controlled.md';
    const original = await service.snapshot(projectId, path);
    expect(original.body).toBe(null);
    const body = '# Controlled memory\nA reviewed fact from a synthetic conversation.';
    const applied = await service.apply(projectId, { path, body, expectedVersion: original.version });
    expect(applied.path).toBe(path);
    expect((await service.snapshot(projectId, path)).body).toBe(body);
    expect(await service.apply(projectId, { path, body, expectedVersion: original.version })).toEqual({ path, unchanged: true });
    await expect(service.apply(projectId, { path, body: 'Unreviewed replacement', expectedVersion: original.version })).rejects.toThrow('changed since review');
    expect((await service.snapshot(projectId, path)).body).toBe(body);
    console.log(
      JSON.stringify({
        evidence: 'real-memory-proposal',
        runtimeVersion: installed.version,
        scope: 'isolated-project',
        readback: true,
        staleOverwriteBlocked: true,
      }),
    );
  } finally {
    await gateway.onModuleDestroy();
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
