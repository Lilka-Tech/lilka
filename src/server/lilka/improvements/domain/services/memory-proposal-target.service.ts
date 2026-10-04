import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { memoryRecordAbsent } from '@/server/lilka/memories/domain/services/memory-record-absence';
import { memoryResultObject } from '@/server/lilka/memories/domain/services/memory-result';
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
    return this.gateway.withStoreExclusive(target, async () => {
      let result: unknown;
      try {
        result = await this.gateway.callTool({ ...target, access: ['read'], name: 'memory_read_page', args: { path } });
      } catch (error) {
        if (memoryRecordAbsent(target.backend, projectId, { path }, result, error)) return { body: null, version: improvementTargetVersion(null) };
        throw error;
      }
      if (memoryRecordAbsent(target.backend, projectId, { path }, result)) return { body: null, version: improvementTargetVersion(null), revision: 0 };
      const record = memoryResultObject(result);
      const page = record.page && typeof record.page === 'object' ? (record.page as Record<string, unknown>) : record;
      const body = typeof page.body === 'string' ? page.body : typeof page.content === 'string' ? page.content : null;
      if (body === null) throw new BadRequestException('Memory provider did not return a verifiable page body');
      return { body, version: improvementTargetVersion(body), ...(Number.isSafeInteger(page.revision) ? { revision: page.revision as number } : {}) };
    });
  }

  async apply(projectId: string, change: Record<string, unknown>) {
    this.validatePath(change.path);
    if (typeof change.body !== 'string' || !change.body.trim() || typeof change.expectedVersion !== 'string')
      throw new BadRequestException('Memory proposal requires body and expectedVersion');
    const path = change.path;
    const body = change.body;
    const target = await this.target(projectId);
    return this.gateway.withStoreExclusive(target, async () => {
      const current = await this.snapshot(projectId, path);
      // A recovered application may have published before the proposal status was saved.
      if (current.body === body) return { path, unchanged: true };
      if (current.version !== change.expectedVersion) throw new ConflictException('Memory target changed since review; reconcile the proposal before applying');
      await this.gateway.validateWrite({
        ...target,
        name: 'memory_write_page',
        args: { path, body, ...(current.revision !== undefined ? { expectedRevision: current.revision } : {}) },
      });
      await this.gateway.callTool({
        ...target,
        access: ['write'],
        name: 'memory_write_page',
        args: { path, body, ...(current.revision !== undefined ? { expectedRevision: current.revision } : {}) },
      });
      const observed = await this.snapshot(projectId, path);
      if (observed.body !== body) throw new ConflictException('Memory application requires reconciliation: readback differs');
      return { path, version: observed.version };
    });
  }
}
