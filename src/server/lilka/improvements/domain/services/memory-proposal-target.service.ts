import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { ResolveMemoryStoreInput } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { memoryRecordAbsent } from '@/server/lilka/memories/domain/services/memory-record-absence';
import { memoryResultObject } from '@/server/lilka/memories/domain/services/memory-result';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { QueryProjectByIdUseCase } from '@/server/lilka/projects/domain/use-cases/query-project-by-id.use-case';
import type { UUID } from '@/server/shared/types/uuid';
import { improvementTargetVersion } from './improvement-target-version';

/** Uses the same project store consumed by memory context; never writes a demonstration copy. */
@Injectable()
export class MemoryProposalTargetService {
  constructor(
    private readonly projects: QueryProjectByIdUseCase,
    private readonly gateway: ScopedMemoryMcpGateway,
    @Optional() private readonly access?: MemoryEngineAccessService,
    @Optional() private readonly nativeStore?: NativeMemoryStoreService,
  ) {}

  private async target(projectId: string) {
    const [result, error] = await this.projects.execute(projectId as UUID);
    if (error) throw error;
    if (!result) throw new NotFoundException('Project not found');
    return { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.PROJECT as const, id: projectId }, project: result.project };
  }

  private validatePath(path: unknown): asserts path is string {
    if (typeof path !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_./-]{0,240}\.md$/.test(path) || path.split('/').some((part) => part === '..' || part === '.'))
      throw new BadRequestException('Memory proposal requires a relative Markdown page path');
  }

  async relevant(projectId: string, query: string): Promise<Array<{ path: string; body: string }>> {
    const target = await this.target(projectId);
    if (!(await this.gateway.hasStore(target))) return [];
    const result = memoryResultObject(
      await this.gateway.callTool({ ...target, access: ['read'], name: 'memory_query', args: { query: query.slice(0, 2000), limit: 5 } }),
    );
    const paths = new Set<string>();
    const collect = (value: unknown) => {
      if (Array.isArray(value)) {
        value.forEach(collect);
        return;
      }
      if (!value || typeof value !== 'object') return;
      const object = value as Record<string, unknown>;
      if (typeof object.path === 'string') paths.add(object.path);
      for (const key of ['hits', 'pages', 'results', 'entries', 'memories']) if (object[key]) collect(object[key]);
    };
    collect(result);
    const records: Array<{ path: string; body: string }> = [];
    for (const path of [...paths].slice(0, 5)) {
      const snapshot = await this.snapshot(projectId, path);
      if (snapshot.body !== null) records.push({ path, body: snapshot.body.slice(0, 8000) });
    }
    return records;
  }

  async snapshot(projectId: string, path: string): Promise<{ body: string | null; version: string; revision?: number }> {
    this.validatePath(path);
    const target = await this.target(projectId);
    return this.snapshotTarget(target, path);
  }
  private async snapshotTarget(target: ResolveMemoryStoreInput, path: string): Promise<{ body: string | null; version: string; revision?: number }> {
    return this.gateway.withStoreExclusive(target, async () => {
      let result: unknown;
      try {
        result = await this.gateway.callTool({ ...target, access: ['read'], name: 'memory_read_page', args: { path } });
      } catch (error) {
        if (memoryRecordAbsent(target.backend, target.scope.id, { path }, result, error)) return { body: null, version: improvementTargetVersion(null) };
        throw error;
      }
      if (memoryRecordAbsent(target.backend, target.scope.id, { path }, result)) return { body: null, version: improvementTargetVersion(null), revision: 0 };
      const record = memoryResultObject(result);
      const page = record.page && typeof record.page === 'object' ? (record.page as Record<string, unknown>) : record;
      const body = typeof page.body === 'string' ? page.body : typeof page.content === 'string' ? page.content : null;
      if (body === null) throw new BadRequestException('Memory provider did not return a verifiable page body');
      return { body, version: improvementTargetVersion(body), ...(Number.isSafeInteger(page.revision) ? { revision: page.revision as number } : {}) };
    });
  }

  async compensationSnapshot(owner: { type: string; id: string }, path: string) {
    this.validatePath(path);
    const target =
      owner.type === 'project'
        ? await this.target(owner.id)
        : await this.access!.resolve({ scopeType: MemoryStoreScopeType.USER, expectedPrincipal: owner.id }, true);
    const value = await this.snapshotTarget(target, path);
    if (!this.nativeStore) throw new BadRequestException('Native memory compensation store unavailable');
    const record = await this.nativeStore.read(target, path);
    return {
      path,
      body: value.body,
      version: value.version,
      title: record?.title ?? null,
      metadata: record?.metadata ?? null,
      sourceIds: record?.sourceIds ?? [],
      taskId: record?.taskId ?? null,
    };
  }
  async restoreCompensation(
    owner: { type: string; id: string },
    before: { path: string; body: string | null; title: string | null; metadata: unknown; sourceIds: string[]; taskId: string | null },
    expectedVersion: string,
  ) {
    this.validatePath(before.path);
    const target =
      owner.type === 'project'
        ? await this.target(owner.id)
        : await this.access!.resolve({ scopeType: MemoryStoreScopeType.USER, expectedPrincipal: owner.id }, true);
    return this.gateway.withStoreExclusive(target, async () => {
      const current = await this.snapshotTarget(target, before.path);
      if (current.version !== expectedVersion) throw new ConflictException('Memory changed after reviewed effect');
      if (!this.nativeStore) throw new BadRequestException('Native memory compensation store unavailable');
      if (before.body === null)
        await this.gateway.callTool({
          ...target,
          access: ['forget'],
          name: 'memory_delete_page',
          args: { path: before.path, expectedRevision: current.revision },
        });
      else
        await this.nativeStore.write(target, {
          path: before.path,
          body: before.body,
          expectedRevision: current.revision,
          title: before.title ?? undefined,
          sourceIds: before.sourceIds,
          taskId: before.taskId ?? undefined,
          ...(before.metadata ? { metadata: before.metadata as import('@/server/lilka/memories/domain/memory-engine.types').MemoryRecordMetadata } : {}),
        });
      if ((await this.snapshotTarget(target, before.path)).body !== before.body) throw new ConflictException('Memory compensation readback differs');
    });
  }
  async applyPrivate(principalId: string, change: Record<string, unknown>, operationId?: string) {
    if (!this.access) throw new BadRequestException('Private memory target authorization unavailable');
    const access = this.access;
    const target = await access.resolve({ scopeType: MemoryStoreScopeType.USER, expectedPrincipal: principalId }, true);
    return this.applyTarget(
      target,
      change,
      async () => {
        await access.resolve({ scopeType: MemoryStoreScopeType.USER, expectedPrincipal: principalId }, true);
      },
      operationId,
    );
  }
  async apply(projectId: string, change: Record<string, unknown>, operationId?: string) {
    return this.applyTarget(await this.target(projectId), change, async () => {}, operationId);
  }
  private async applyTarget(
    target: ResolveMemoryStoreInput,
    change: Record<string, unknown>,
    authorize: () => Promise<void> = async () => {},
    operationId?: string,
  ) {
    this.validatePath(change.path);
    if (typeof change.body !== 'string' || !change.body.trim() || typeof change.expectedVersion !== 'string')
      throw new BadRequestException('Memory proposal requires body and expectedVersion');
    const path = change.path;
    const body = change.body;
    return this.gateway.withStoreExclusive(target, async () => {
      await authorize();
      const current = await this.snapshotTarget(target, path);
      // A recovered application may have published before the proposal status was saved.
      if (current.body === body) return { path, unchanged: true };
      if (current.version !== change.expectedVersion) throw new ConflictException('Memory target changed since review; reconcile the proposal before applying');
      await this.gateway.validateWrite({
        ...target,
        name: 'memory_write_page',
        args: {
          path,
          body,
          ...(current.revision !== undefined ? { expectedRevision: current.revision } : {}),
          ...(operationId ? { requestKey: `improvement:${operationId}` } : {}),
        },
      });
      await this.gateway.callTool({
        ...target,
        access: ['write'],
        name: 'memory_write_page',
        args: {
          path,
          body,
          ...(current.revision !== undefined ? { expectedRevision: current.revision } : {}),
          ...(operationId ? { requestKey: `improvement:${operationId}` } : {}),
        },
      });
      await authorize();
      const observed = await this.snapshotTarget(target, path);
      if (observed.body !== body) throw new ConflictException('Memory application requires reconciliation: readback differs');
      return { path, version: observed.version };
    });
  }
}
