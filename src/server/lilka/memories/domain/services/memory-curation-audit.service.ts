import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager } from 'typeorm';
import { IsNull, QueryFailedError, Repository } from 'typeorm';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { MemoryCurationWriteEntity } from '../entities/memory-curation-write.entity';
import type { CurationAuthority } from '../history.types';
import { MemoryBackendKind, MemoryStoreScopeType } from '../memory-runtime.types';
import { MemoryReconciliationRequiredError } from './memory-reconciliation-required.error';

@Injectable()
export class MemoryCurationAuditService {
  constructor(
    @InjectRepository(MemoryCurationWriteEntity) private readonly writes: Repository<MemoryCurationWriteEntity>,
    @InjectRepository(TaskEntity) private readonly tasks: Repository<TaskEntity>,
  ) {}

  async execute(input: {
    taskId?: string | null;
    backend: MemoryBackendKind;
    scopeType: MemoryStoreScopeType;
    operation: string;
    args?: Record<string, unknown>;
    sourceIds?: string[];
    write: () => Promise<unknown>;
    verifyExisting?: (write: MemoryCurationWriteEntity) => Promise<unknown>;
    validateReusePublication?: (manager: EntityManager, authority: CurationAuthority) => Promise<void>;
  }): Promise<unknown> {
    if (!input.taskId) throw new Error('Memory writes require a task created by a user-configured Lilka trigger');
    const task = await this.tasks.findOne({ where: { id: input.taskId as never }, select: { id: true, triggerExecution: true } });
    if (!task?.triggerExecution) throw new Error('Memory writes require immutable trigger provenance');
    const triggerExecutionId = task.triggerExecution.id;
    const requestHash = createHash('sha256')
      .update(stableJson({ backend: input.backend, scopeType: input.scopeType, operation: input.operation, args: input.args ?? {} }))
      .digest('hex');
    const authority = task.triggerExecution.curation;
    if (authority && !input.sourceIds?.length) throw new Error('Curation writes require explicit evidence source IDs');
    if (authority && authority.target.type !== input.scopeType) throw new Error('Memory write scope differs from curation authority');
    const operationKey = authority
      ? createHash('sha256')
          .update(stableJson({ batchId: authority.batchId, target: authority.target, requestHash }))
          .digest('hex')
      : null;
    const identity = operationKey ? { operationKey } : { taskId: task.id, requestHash };
    const prior = await this.writes.findOne({ where: identity });
    if (prior?.status === 'completed') return this.reuseCompleted(prior, authority ? input.sourceIds : undefined);
    if (prior?.status === 'running') throw new Error('An identical memory write is already running for this trigger task');
    if (prior?.status === 'unknown') throw new MemoryReconciliationRequiredError('Memory write requires provider reconciliation before retry');

    // A changed argument or a different task is not reconciliation. The caller
    // holds the gateway's store lock across this check and provider dispatch.
    if (
      authority &&
      (await this.writes.findOne({
        where: {
          backend: input.backend,
          scopeType: input.scopeType,
          scopeId: authority.target.id,
          status: 'unknown',
        },
        select: { id: true },
      }))
    ) {
      throw new MemoryReconciliationRequiredError();
    }

    // Keep per-batch audit identity. Reuse only an exact request in this store,
    // and only when the caller verifies live provider content under its store lock.
    if (!prior && authority && input.verifyExisting) {
      const candidate = await this.writes.findOne({
        where: {
          backend: input.backend,
          scopeType: input.scopeType,
          scopeId: authority.target.id,
          requestHash,
          status: 'completed',
          supersededByBatchId: IsNull(),
        },
        order: { createdAt: 'DESC', id: 'DESC' },
      });
      if (candidate) {
        const result = await input.verifyExisting(candidate);
        return runSerializedTransaction(this.writes.manager.connection, async (manager) => {
          await input.validateReusePublication?.(manager, authority);
          const repo = manager.getRepository(MemoryCurationWriteEntity);
          const current = await repo.findOneBy({ id: candidate.id });
          if (
            !current ||
            current.status !== 'completed' ||
            current.supersededByBatchId ||
            current.requestHash !== requestHash ||
            current.scopeId !== authority.target.id ||
            current.backend !== input.backend ||
            current.scopeType !== input.scopeType ||
            current.operation !== candidate.operation ||
            stableJson(current.sourceIds) !== stableJson(candidate.sourceIds) ||
            stableJson(current.request) !== stableJson(candidate.request)
          ) {
            throw new Error('Memory record changed during provenance verification');
          }
          const existing = await repo.findOneBy(identity);
          if (existing) throw new Error('Provenance operation changed during verification; retry under the current state');
          await repo.save(
            repo.create({
              taskId: task.id,
              triggerExecutionId,
              backend: input.backend,
              scopeType: input.scopeType,
              operation: input.operation,
              requestHash,
              operationKey,
              status: 'completed',
              error: null,
              result,
              batchId: authority.batchId,
              scopeId: authority.target.id,
              sourceIds: [...new Set(input.sourceIds!)],
              request: input.args ?? {},
            }),
          );
          return result;
        });
      }
    }

    let row = prior;
    if (!row) {
      try {
        row = await this.writes.save(
          this.writes.create({
            taskId: task.id,
            triggerExecutionId: task.triggerExecution.id,
            backend: input.backend,
            scopeType: input.scopeType,
            operation: input.operation,
            requestHash,
            operationKey,
            status: 'running',
            error: null,
            ...(authority
              ? { batchId: authority.batchId, scopeId: authority.target.id, sourceIds: [...new Set(input.sourceIds!)], request: input.args ?? {} }
              : {}),
          }),
        );
      } catch (error) {
        if (!isUniqueConstraint(error)) throw error;
        row = await this.writes.findOne({ where: identity });
        if (!row) throw error;
        if (row.status === 'completed') return this.reuseCompleted(row, authority ? input.sourceIds : undefined);
        if (row.status === 'running') throw new Error('An identical memory write is already running for this trigger task');
        if (row.status === 'unknown') throw new MemoryReconciliationRequiredError('Memory write requires provider reconciliation before retry');
      }
    } else {
      await this.writes.update(row.id, { status: 'running', error: null });
    }

    try {
      const result = await input.write();
      row.status = 'completed';
      row.result = result;
      row.error = null;
      await this.writes.save(row);
      return result;
    } catch (error) {
      await this.writes.update(row.id, {
        status: authority ? 'unknown' : 'failed',
        error: authority ? 'PROVIDER_RECONCILIATION_REQUIRED' : error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  private async reuseCompleted(row: MemoryCurationWriteEntity, sourceIds?: string[]): Promise<unknown> {
    if (row.supersededByBatchId) throw new Error('Superseded memory write requires current-record reconciliation');
    if (!sourceIds?.some((id) => !row.sourceIds?.includes(id))) return row.result;
    return runSerializedTransaction(this.writes.manager.connection, async (manager) => {
      const repo = manager.getRepository(MemoryCurationWriteEntity);
      const current = await repo.findOneByOrFail({ id: row.id });
      if (current.supersededByBatchId) throw new Error('Superseded memory write requires current-record reconciliation');
      if (current.status !== 'completed') throw new Error('Memory write state changed while adding provenance');
      const combined = [...new Set([...(current.sourceIds ?? []), ...sourceIds])].sort();
      await repo.update(current.id, { sourceIds: combined });
      return current.result;
    });
  }
}

function isUniqueConstraint(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driverError = error.driverError as { code?: string; message?: string } | undefined;
  const message = `${driverError?.code ?? ''} ${driverError?.message ?? ''} ${error.message}`;
  return /SQLITE_CONSTRAINT|UNIQUE constraint failed/i.test(message);
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
      .join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}
