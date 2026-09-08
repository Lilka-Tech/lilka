import { expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { MemoryStorePathService } from '@/server/lilka/memories/domain/services/memory-store-path.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';

it.skipIf(process.platform !== 'linux' || process.env.LILKA_HISTORY_LINUX_PROVIDERS !== '1')(
  'writes and reads both real Linux engines across restart without crossing user or project stores',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'lilka-linux-providers-'));
    const gateway = new ScopedMemoryMcpGateway(
      { info() {}, warn() {}, error() {} } as any,
      new MemoryStorePathService(directory),
      {
        resolveInstalled(backend: MemoryBackendKind) {
          const installRoot = join('/opt/memory', backend);
          return {
            backend,
            version: backend === 'operational' ? '2.0.3' : '3.9.0',
            installRoot,
            command: join(installRoot, backend === 'operational' ? 'ai-memory' : 'bin/mempalace-mcp'),
          };
        },
      } as any,
      new MemoryMcpToolPolicyService(),
    );
    try {
      for (const type of [MemoryStoreScopeType.USER, MemoryStoreScopeType.PROJECT])
        for (const backend of [MemoryBackendKind.OPERATIONAL, MemoryBackendKind.INVESTIGATIVE]) {
          const scope = { type, id: randomUUID() };
          const project = type === MemoryStoreScopeType.PROJECT ? { id: scope.id, localFolderPath: join(directory, scope.id) } : undefined;
          if (project) await mkdir(project.localFolderPath);
          const marker = `SYNTHETIC_${randomUUID()}`;
          const write =
            backend === 'operational'
              ? { name: 'memory_write_page', args: { path: 'facts/synthetic.md', body: marker } }
              : { name: 'mempalace_kg_add', args: { subject: 'Synthetic', predicate: 'marker', object: marker } };
          const read =
            backend === 'operational'
              ? { name: 'memory_read_page', args: { path: 'facts/synthetic.md' } }
              : { name: 'mempalace_kg_query', args: { entity: 'Synthetic' } };
          await gateway.callTool({ backend, scope, project, access: ['write'], ...write });
          if (backend === MemoryBackendKind.INVESTIGATIVE) {
            await gateway.callTool({
              backend,
              scope,
              project,
              access: ['write'],
              name: 'mempalace_add_drawer',
              args: { wing: 'validation', room: 'history', content: `Synthetic history validation: the purple notebook belongs to ${marker}.` },
            });
            const found = await gateway.callTool({
              backend,
              scope,
              project,
              access: ['read'],
              name: 'mempalace_search',
              args: { query: 'Who owns the purple notebook?', wing: 'validation' },
            });
            expect(JSON.stringify(found)).toContain(marker);
          }
          expect(JSON.stringify(await gateway.callTool({ backend, scope, project, access: ['read'], ...read }))).toContain(marker);
          await gateway.disconnect((await gateway.status({ backend, scope, project })).processKey);
          expect(JSON.stringify(await gateway.callTool({ backend, scope, project, access: ['read'], ...read }))).toContain(marker);
          let foreign: unknown;
          const otherId = randomUUID();
          const otherProject = project ? { id: otherId, localFolderPath: join(directory, otherId) } : undefined;
          if (otherProject) await mkdir(otherProject.localFolderPath);
          try {
            foreign = await gateway.callTool({ backend, scope: { ...scope, id: otherId }, project: otherProject, access: ['read'], ...read });
          } catch (error) {
            foreign = String(error);
          }
          expect(JSON.stringify(foreign)).not.toContain(marker);
          if (project && otherProject) {
            let moved: unknown;
            try {
              moved = await gateway.callTool({
                backend,
                scope,
                project: { ...project, localFolderPath: otherProject.localFolderPath },
                access: ['read'],
                ...read,
              });
            } catch (error) {
              moved = String(error);
            }
            expect(JSON.stringify(moved)).not.toContain(marker);
            expect(JSON.stringify(await gateway.callTool({ backend, scope, project, access: ['read'], ...read }))).toContain(marker);
          }
        }
    } finally {
      await gateway.onModuleDestroy();
      await rm(directory, { recursive: true, force: true });
    }
  },
  60_000,
);
