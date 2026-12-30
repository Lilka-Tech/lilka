import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { MemoryBackendKind, MemoryStoreScopeType } from '../memory-runtime.types';
import type { MemoryContextBundle, MemoryDegradation, MemoryScopeContext } from './memory-context.types';
import { MemoryEngineRetrievalService } from './memory-engine-retrieval.service';
import { NativeMemoryMigrationService } from './native-memory-migration.service';
import { NativeMemoryStoreService } from './native-memory-store.service';
import { resolvePrivateMemoryPrincipal } from './private-memory-principal';

export type BuildMemoryContextInput = {
  agent?: Partial<Pick<AgentEntity, 'injectUserMemory' | 'injectProjectMemory'>>;
  userProfileId?: string | null;
  projectId?: string | null;
  conversationId?: string | null;
  query?: string;
  preserveEntries?: boolean;
  /** Retrieve secondary documents instead of memory.md. */
  retrieval?: boolean;
  /** Line hooks must also respect the scope's principal injection setting. */
  respectScopeInjection?: boolean;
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
    const { injectUserMemory, injectProjectMemory } = input.agent ?? {};
    const userProfileId = injectUserMemory === false ? null : input.userProfileId;
    const projectId = injectProjectMemory === false ? null : input.projectId;
    if (!userProfileId && !projectId) return {};
    const principal = resolvePrivateMemoryPrincipal(await this.settings.execute());
    const independentRetrieval = input.retrieval && !input.respectScopeInjection;
    const scopes = await this.readEnabledScopes({ ...input, userProfileId, projectId }, principal, independentRetrieval);
    input.abortSignal?.throwIfAborted();
    const currentPrincipal = resolvePrivateMemoryPrincipal(await this.settings.execute());
    input.abortSignal?.throwIfAborted();
    return this.buildBundle(scopes, currentPrincipal === principal);
  }

  private async readEnabledScopes(input: BuildMemoryContextInput, principal: string, independentRetrieval?: boolean) {
    const { userProfileId, projectId } = input;
    const includeUser =
      userProfileId &&
      userProfileId === principal &&
      (independentRetrieval ||
        (await this.store.readInjection({ backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: principal } })));
    const project = projectId ? await this.projects.findOneBy({ id: projectId as never }) : null;
    return Promise.all([
      includeUser ? this.readScope(MemoryScopeType.USER, principal, undefined, input) : undefined,
      project && (independentRetrieval || project.injectMemoryContext !== false)
        ? this.readScope(MemoryScopeType.PROJECT, project.id, project, input)
        : undefined,
    ]);
  }

  private buildBundle(scopes: (MemoryScopeContext | undefined)[], samePrincipal: boolean): MemoryContextBundle {
    if (!samePrincipal) {
      return {
        warnings: scopes
          .filter((scope): scope is MemoryScopeContext => Boolean(scope))
          .map((scope) => ({
            scopeType: scope.scopeType,
            scopeId: scope.scopeId,
            code: 'account-changed',
            reason: 'Active account changed while loading memory; context omitted',
            recovery: 'refresh',
          })),
      };
    }
    const [userMemory, projectMemory] = scopes.map((scope) => (scope?.profile || scope?.entries.length ? scope : undefined));
    const warnings = scopes.flatMap((scope) => (scope?.degraded ? [scope.degraded] : []));
    return {
      ...(userMemory ? { userMemory } : {}),
      ...(projectMemory ? { projectMemory } : {}),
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
    let failureCode: MemoryDegradation['code'] = 'unavailable';
    try {
      const migration = await this.migration.migrate(input);
      if (migration.conflicts) {
        failureCode = 'migration-required';
        throw new Error('Legacy memory migration requires conflict resolution');
      }
      if (options.retrieval) {
        const selection = this.retrieval ? await this.retrieval.retrieve(input, { query: options.query }) : { records: [], omitted: 0, budget: 0 };
        const { records } = selection;
        const entries: { id: string; title: string; content: string }[] = [];
        let bytes = 0,
          omitted = selection.omitted ?? 0;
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
                      code: 'budget-exceeded',
                      omitted,
                      budget: Math.min(selection.budget ?? NATIVE_MEMORY_CONTEXT_BYTES_PER_SCOPE, NATIVE_MEMORY_CONTEXT_BYTES_PER_SCOPE),
                      recovery: 'memory_read',
                      reason: `${omitted} retrieved memories omitted by retrieval/injection budgets; use memory_read for complete documents`,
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
      if (configuration.pending) {
        failureCode = 'migration-required';
        throw new Error('Legacy per-agent memory opt-outs require an explicit scope injection choice in Memory settings');
      }
      if (Buffer.byteLength(record.body, 'utf8') > NATIVE_MEMORY_CONTEXT_BYTES_PER_SCOPE) {
        failureCode = 'budget-exceeded';
        throw new Error(
          `Principal memory exceeds the ${NATIVE_MEMORY_CONTEXT_BYTES_PER_SCOPE}-byte scope injection budget; edit memory.md or read it explicitly`,
        );
      }
      return { scopeType, scopeId, profile: { id: record.id, version: record.revision, content: record.body }, entries: [] };
    } catch (error) {
      options.abortSignal?.throwIfAborted();
      const reason = error instanceof Error ? error.message : String(error);
      this.logger?.warn({ scopeType, scopeId, error: reason }, 'Native memory context unavailable');
      return {
        scopeType,
        scopeId,
        entries: [],
        degraded: {
          scopeType,
          scopeId,
          reason,
          code: failureCode,
          recovery: failureCode === 'budget-exceeded' ? 'memory_read' : 'memory-settings',
          ...(failureCode === 'budget-exceeded' ? { omitted: 1, budget: NATIVE_MEMORY_CONTEXT_BYTES_PER_SCOPE } : {}),
        },
      };
    }
  }
}
