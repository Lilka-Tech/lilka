import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { MemoryCurationWriteEntity } from '../entities/memory-curation-write.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '../memory-runtime.types';

@Injectable()
export class MemoryCurationAuditService {
  constructor(
    @InjectRepository(MemoryCurationWriteEntity) private readonly writes: Repository<MemoryCurationWriteEntity>,
    @InjectRepository(TaskEntity) private readonly tasks: Repository<TaskEntity>,
  ) {}

  async execute(input: { taskId?: string | null; backend: MemoryBackendKind; scopeType: MemoryStoreScopeType; operation: string; args?: Record<string, unknown>; write: () => Promise<unknown> }): Promise<unknown> {
    if (!input.taskId) throw new Error('Memory writes require a task created by a user-configured Lilka trigger');
    const task = await this.tasks.findOne({ where: { id: input.taskId as never }, select: { id: true, triggerExecution: true } });
    if (!task?.triggerExecution) throw new Error('Memory writes require immutable trigger provenance');
    const requestHash = createHash('sha256').update(stableJson({ backend: input.backend, scopeType: input.scopeType, operation: input.operation, args: input.args ?? {} })).digest('hex');
    const prior = await this.writes.findOne({ where: { taskId: task.id, requestHash } });
    if (prior?.status === 'completed') return prior.result;
    if (prior?.status === 'running') throw new Error('An identical memory write is already running for this trigger task');

    let row = prior;
    if (!row) {
      try {
        row = await this.writes.save(this.writes.create({
          taskId: task.id, triggerExecutionId: task.triggerExecution.id, backend: input.backend, scopeType: input.scopeType,
          operation: input.operation, requestHash, status: 'running', error: null,
        }));
      } catch (error) {
        if (!isUniqueConstraint(error)) throw error;
        row = await this.writes.findOne({ where: { taskId: task.id, requestHash } });
        if (!row) throw error;
        if (row.status === 'completed') return row.result;
        if (row.status === 'running') throw new Error('An identical memory write is already running for this trigger task');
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
      await this.writes.update(row.id, { status: 'failed', error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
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
  if (value && typeof value === 'object') return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}
