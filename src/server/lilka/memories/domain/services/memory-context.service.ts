import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { MemoryBackendKind, MemoryStoreScopeType } from '../memory-runtime.types';
import type { MemoryContextBundle, MemoryScopeContext } from './memory-context.types';
import { MemoryEngineRetrievalService } from './memory-engine-retrieval.service';
import { NativeMemoryMigrationService } from './native-memory-migration.service';
import { NativeMemoryStoreService } from './native-memory-store.service';
import { resolvePrivateMemoryPrincipal } from './private-memory-principal';

export type BuildMemoryContextInput = {
  userProfileId?: string | null;
  projectId?: string | null;
  conversationId?: string | null;
  query?: string;
  preserveEntries?: boolean;
  /** Explicit hook retrieval, independent from principal injection toggles. */
  retrieval?: boolean;
  abortSignal?: AbortSignal;
};

// Limits apply to injection only; complete documents remain available through
// memory_read. Oversized content is reported instead of silently truncated.
export const NATIVE_MEMORY_CONTEXT_BYTES_PER_SCOPE = 24_000;

@Injectable()
export class MemoryContextService {
  constructor(
    private readonly store: NativeMemoryStoreService,
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    private readonly settings: GetOrCreateDefaultUserSettingsUseCase,
    private readonly migration: NativeMemoryMigrationService,
    @Optional() @InjectPinoLogger(MemoryContextService.name) private readonly logger?: PinoLogger,
    @Optional() private readonly retrieval?: MemoryEngineRetrievalService,
  ) {}

  async build(input: BuildMemoryContextInput): Promise<MemoryContextBundle> {
    input.abortSignal?.throwIfAborted();
    const settings = await this.settings.execute();
    const principal = resolvePrivateMemoryPrincipal(settings);
    const userInjection = await this.store.readInjection({ backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: principal } });
    const project = input.projectId ? await this.projects.findOneBy({ id: input.projectId as never }) : null;
    const scopes = await Promise.all([
      input.userProfileId && input.userProfileId === principal && (input.retrieval || userInjection)
        ? this.readScope(MemoryScopeType.USER, principal, undefined, input)
        : undefined,
      project && (input.retrieval || project.injectMemoryContext !== false) ? this.readScope(MemoryScopeType.PROJECT, project.id, project, input) : undefined,
    ]);
    input.abortSignal?.throwIfAborted();
    const currentPrincipal = resolvePrivateMemoryPrincipal(await this.settings.execute());
    input.abortSignal?.throwIfAborted();
    if (currentPrincipal !== principal && scopes[0]) {
      scopes[0] = {
        scopeType: MemoryScopeType.USER,
        scopeId: principal,
        entries: [],
        degraded: { scopeType: MemoryScopeType.USER, scopeId: principal, reason: 'Active account changed while loading private memory; context omitted' },
      };
    }
    const [userMemory, projectMemory] = scopes;
    const warnings = scopes.flatMap((scope) => (scope?.degraded ? [scope.degraded] : []));
    const attach = (scope?: MemoryScopeContext) => (scope?.profile || scope?.entries.length ? scope : undefined);
    return {
      ...(attach(userMemory) ? { userMemory: attach(userMemory) } : {}),
      ...(attach(projectMemory) ? { projectMemory: attach(projectMemory) } : {}),
      ...(warnings.length ? { warnings } : {}),
    };
  }

  private async readScope(
    scopeType: MemoryScopeType,
    scopeId: string,
    project: ProjectEntity | undefined,
    options: BuildMemoryContextInput,
  ): Promise<MemoryScopeContext | undefined> {
    const input = {
      backend: MemoryBackendKind.OPERATIONAL,
      scope: { type: scopeType === MemoryScopeType.USER ? MemoryStoreScopeType.USER : MemoryStoreScopeType.PROJECT, id: scopeId },
      project,
    };
    try {
      const migration = await this.migration.migrate(input);
      if (migration.conflicts) throw new Error('Legacy memory migration requires conflict resolution');
      if (options.retrieval) {
        const { records } = this.retrieval ? await this.retrieval.retrieve(input, { query: options.query }) : { records: [] };
        const entries: { id: string; title: string; content: string }[] = [];
        let bytes = 0,
          omitted = 0;
        for (const record of records.filter((record) => record.path !== 'memory.md')) {
          const title = record.title || record.path;
          const size = Buffer.byteLength(`${title}\n${record.body}`, 'utf8');
          if (bytes + size > NATIVE_MEMORY_CONTEXT_BYTES_PER_SCOPE) {
            omitted++;
            continue;
          }
          bytes += size;
          entries.push({ id: record.id, title, content: record.body });
        }
        return entries.length || omitted
          ? {
              scopeType,
              scopeId,
              entries,
              ...(omitted
                ? {
                    degraded: {
                      scopeType,
                      scopeId,
                      reason: `${omitted} retrieved memories exceed the ${NATIVE_MEMORY_CONTEXT_BYTES_PER_SCOPE}-byte scope injection budget; use memory_read for complete documents`,
                    },
                  }
                : {}),
            }
          : undefined;
      }
      const record = await this.store.read(input, 'memory.md');
      if (
        !record ||
        record.deleted ||
        !record.body.trim() ||
        (record.metadata && (record.metadata.validity !== 'current' || record.metadata.claims.some((claim) => claim.basis === 'hypothesis')))
      )
        return undefined;
      const configuration = await this.migration.principalConfiguration(input);
      if (configuration.pending) throw new Error('Legacy per-agent memory opt-outs require an explicit scope injection choice in Memory settings');
      if (Buffer.byteLength(record.body, 'utf8') > NATIVE_MEMORY_CONTEXT_BYTES_PER_SCOPE)
        throw new Error(
          `Principal memory exceeds the ${NATIVE_MEMORY_CONTEXT_BYTES_PER_SCOPE}-byte scope injection budget; edit memory.md or read it explicitly`,
        );
      return { scopeType, scopeId, profile: { id: record.id, version: record.revision, content: record.body }, entries: [] };
    } catch (error) {
      options.abortSignal?.throwIfAborted();
      const reason = error instanceof Error ? error.message : String(error);
      this.logger?.warn({ scopeType, scopeId, error: reason }, 'Native memory context unavailable');
      return { scopeType, scopeId, entries: [], degraded: { scopeType, scopeId, reason } };
    }
  }
}
