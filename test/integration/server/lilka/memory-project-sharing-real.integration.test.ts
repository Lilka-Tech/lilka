import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { MemoryRuntimeCatalogService } from '@/server/lilka/memories/domain/services/memory-runtime-catalog.service';
import { MemoryRuntimeInstallService } from '@/server/lilka/memories/domain/services/memory-runtime-install.service';
import { MemoryStorePathService } from '@/server/lilka/memories/domain/services/memory-store-path.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

for (const initialized of [false, true])
  test.skipIf(process.env.LILKA_MEMORY_REAL_SHARING !== '1')(
    `real ai-memory sharing with ${initialized ? 'existing' : 'fresh'} receiver preserves retrieval, updates, deletion and conflicts`,
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'lilka-memory-sharing-'));
      const workspace = join(root, 'workspace');
      await mkdir(join(workspace, '.agents'), { recursive: true });
      const logger = { info() {}, warn() {} } as never;
      const runtime = new MemoryRuntimeInstallService(logger, new MemoryRuntimeCatalogService());
      await runtime.install(MemoryBackendKind.OPERATIONAL);
      const make = (instance: string) =>
        new ScopedMemoryMcpGateway(
          logger,
          new MemoryStorePathService(join(root, instance, 'users'), join(root, instance, 'projects')),
          runtime,
          new MemoryMcpToolPolicyService(),
        );
      const a = make('a'),
        b = make('b');
      const target = () => {
        const id = randomUUID();
        return {
          backend: MemoryBackendKind.OPERATIONAL,
          scope: { type: MemoryStoreScopeType.PROJECT, id },
          project: { id, localFolderPath: workspace },
        };
      };
      const aTarget = target(),
        bTarget = target();
      const operation = (gateway: ScopedMemoryMcpGateway, input: ReturnType<typeof target>, name: string, args: Record<string, unknown>) =>
        gateway.callTool({
          ...input,
          access: ['read', 'write', 'forget'],
          name,
          args,
        });
      const read = (gateway: ScopedMemoryMcpGateway, input: ReturnType<typeof target>) =>
        operation(gateway, input, 'memory_read_page', {
          path: 'notes/sharing.md',
        });
      try {
        // B may already use project memory before joining the shared project; its provider UUIDs differ.
        if (initialized)
          await operation(b, bTarget, 'memory_write_page', {
            path: 'notes/from-b.md',
            body: '# B\nB_STARTED_INDEPENDENTLY',
          });
        await operation(a, aTarget, 'memory_write_page', {
          path: 'notes/sharing.md',
          body: '# Shared\nORIGINAL_SHARING_MARKER',
        });
        expect((await a.exportProjectMemory(aTarget)).files).toBeGreaterThan(0);
        if (!initialized) {
          // Fault injection stops only the initial rebuild. The retry uses the real binary.
          const original = Reflect.get(b, 'run').bind(b);
          Reflect.set(b, 'run', (execution: { args: string[] }, signal: AbortSignal) => {
            if (execution.args.includes('reindex')) throw new Error('Injected interruption before reindex');
            return original(execution, signal);
          });
          await expect(b.importProjectMemory(bTarget)).rejects.toThrow('Injected interruption');
          await expect(read(b, bTarget)).rejects.toThrow('restoration is incomplete');
          Reflect.set(b, 'run', original);
        }
        const restored = await b.importProjectMemory(bTarget);
        // The interrupted initial restore already copied the text; its retry must rebuild the index.
        if (initialized) expect(restored.files).toBeGreaterThan(0);
        else expect(restored.files).toBe(0);
        expect(JSON.stringify(await read(b, bTarget))).toContain('ORIGINAL_SHARING_MARKER');
        await operation(b, bTarget, 'memory_write_page', {
          path: 'notes/sharing.md',
          body: '# Shared\nUPDATED_SHARING_MARKER',
        });
        await b.exportProjectMemory(bTarget);
        await a.importProjectMemory(aTarget);
        if (initialized)
          expect(
            JSON.stringify(
              await operation(a, aTarget, 'memory_read_page', {
                path: 'notes/from-b.md',
              }),
            ),
          ).toContain('B_STARTED_INDEPENDENTLY');
        expect(JSON.stringify(await read(a, aTarget))).toContain('UPDATED_SHARING_MARKER');
        expect(JSON.stringify(await read(a, aTarget))).not.toContain('ORIGINAL_SHARING_MARKER');
        await operation(a, aTarget, 'memory_delete_page', {
          path: 'notes/sharing.md',
        });
        await a.exportProjectMemory(aTarget);
        await b.importProjectMemory(bTarget);
        await expect(read(b, bTarget)).rejects.toThrow();
        await operation(a, aTarget, 'memory_write_page', {
          path: 'notes/sharing.md',
          body: '# Shared\nCONCURRENT_A',
        });
        await operation(b, bTarget, 'memory_write_page', {
          path: 'notes/sharing.md',
          body: '# Shared\nCONCURRENT_B',
        });
        const concurrent = await Promise.allSettled([a.exportProjectMemory(aTarget), b.exportProjectMemory(bTarget)]);
        expect(concurrent.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
        expect(concurrent.filter((result) => result.status === 'rejected')).toHaveLength(1);
        expect(JSON.stringify(await read(a, aTarget))).toContain('CONCURRENT_A');
        expect(JSON.stringify(await read(b, bTarget))).toContain('CONCURRENT_B');
      } finally {
        await Promise.all([a.onModuleDestroy(), b.onModuleDestroy()]);
        await rm(root, { recursive: true, force: true });
      }
    },
    120_000,
  );
