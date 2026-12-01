import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, type EntityManager, In, IsNull, Repository } from 'typeorm';
import { assertHistoryDiagnosticWriteAllowed } from '@/server/lilka/memories/domain/services/history-diagnostic-write-guard';
import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';
import { ContextCheckpointEntity, type ContextCheckpointOwnerType } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint.entity';
import { ContextCheckpointPointerEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint-pointer.entity';
import { ContextCheckpointSourceEntity } from '@/server/lilka/messages/journal/domain/entities/context-checkpoint-source.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

export type AppendContextCheckpointInput = {
  ownerType: ContextCheckpointOwnerType;
  ownerId: string;
  idempotencyKey: string;
  reason: string;
  status?: 'completed' | 'failed';
  sourceReferences: string[];
  summary?: string | null;
  retainedSourceReferences?: string[];
  tokensBefore?: number;
  summaryTokens?: number;
  retainedTokens?: number;
  tokensAfter?: number;
  modelMetadata?: Record<string, unknown> | null;
  policyVersion?: string;
  traceId?: string | null;
  contextSnapshotId?: string | null;
  traceEventId?: string | null;
  failure?: unknown;
  modelCallId?: string | null;
  resumeModelCallId?: string | null;
  sources?: Array<{
    disposition: ContextCheckpointSourceEntity['disposition'];
    sourceEventId?: string | null;
    sourceExecutionSequence?: number | null;
    sourceMessageId?: string | null;
    sourcePartId?: string | null;
    sourceCheckpointId?: string | null;
    digest?: string | null;
    tokenEstimate?: number | null;
  }>;
};

@Injectable()
export class ContextCheckpointService {
  private static readonly SQLITE_WRITE_RETRIES = 8;
  private readonly writeQueues = new Map<string, Promise<unknown>>();

  constructor(
    @InjectPinoLogger(ContextCheckpointService.name)
    private readonly logger: PinoLogger,
    private readonly dataSource: DataSource,
    @InjectRepository(ContextCheckpointEntity)
    private readonly checkpoints: Repository<ContextCheckpointEntity>,
    @InjectRepository(ContextCheckpointPointerEntity)
    private readonly pointers: Repository<ContextCheckpointPointerEntity>,
    private readonly redaction: TraceRedactionService,
  ) {}

  async append(input: AppendContextCheckpointInput): Promise<ContextCheckpointEntity> {
    const ownerKey = this.ownerKey(input.ownerType, input.ownerId);
    const guarded = this.dataSource.hasMetadata?.(ExecutionTraceEntity) && (input.ownerType === 'execution' || !!input.traceId);
    return this.serialize(ownerKey, async () => {
      for (let attempt = 0; attempt < ContextCheckpointService.SQLITE_WRITE_RETRIES; attempt += 1) {
        const existing = guarded ? null : await this.findIdempotent(input);
        if (existing) return existing;
        try {
          return await this.appendAtomically(ownerKey, input);
        } catch (error) {
          const raced = guarded ? null : await this.findIdempotent(input);
          if (raced) return raced;
          if (!this.isRetryableSqliteWrite(error) || attempt === ContextCheckpointService.SQLITE_WRITE_RETRIES - 1) throw error;
          await new Promise((resolve) => setTimeout(resolve, Math.min(5 * 2 ** attempt, 100)));
        }
      }
      throw new Error(`Unable to allocate checkpoint version for owner "${ownerKey}"`);
    });
  }

  async findActive(ownerType: ContextCheckpointOwnerType, ownerId: string): Promise<ContextCheckpointEntity | null> {
    const pointer = await this.pointers.findOne({ where: { ownerKey: this.ownerKey(ownerType, ownerId), ownerType, ownerId } });
    if (!pointer) return null;
    return this.checkpoints.findOne({ where: { id: pointer.activeCheckpointId, ownerType, ownerId, version: pointer.activeVersion } });
  }

  async findActiveIdentity(ownerType: ContextCheckpointOwnerType, ownerId: string): Promise<{ id: string } | null> {
    const pointer = await this.pointers.findOne({ where: { ownerKey: this.ownerKey(ownerType, ownerId), ownerType, ownerId } });
    return pointer ? { id: pointer.activeCheckpointId } : null;
  }

  async findActiveBounded(ownerType: ContextCheckpointOwnerType, ownerId: string, owner: ContextSourceOwner): Promise<ContextCheckpointEntity | null> {
    return runSerializedTransaction(this.dataSource, async (manager) => {
      const pointer = await manager
        .getRepository(ContextCheckpointPointerEntity)
        .findOne({ where: { ownerKey: this.ownerKey(ownerType, ownerId), ownerType, ownerId } });
      if (!pointer) return null;
      return owner.hydrate(
        async () => {
          const bytes = manager
            .getRepository(ContextCheckpointEntity)
            .metadata.columns.map((column) => `COALESCE(length(CAST("${column.databaseName.replaceAll('"', '""')}" AS BLOB)),0)`)
            .join(' + ');
          const [row] = await manager.query(
            `SELECT COUNT(*) rows,COALESCE(SUM(${bytes}),0) bytes FROM context_checkpoint_entity WHERE id=? AND ownerType=? AND ownerId=? AND version=?`,
            [pointer.activeCheckpointId, ownerType, ownerId, pointer.activeVersion],
          );
          return { rows: Number(row.rows), bytes: Number(row.bytes) };
        },
        () =>
          manager
            .getRepository(ContextCheckpointEntity)
            .findOne({ where: { id: pointer.activeCheckpointId, ownerType, ownerId, version: pointer.activeVersion } }),
      );
    });
  }

  async presentationPage(ownerId: string, beforeVersion?: number, limit = 32) {
    const count = Math.min(32, Math.max(1, limit));
    const query = this.checkpoints
      .createQueryBuilder('checkpoint')
      .select([
        'checkpoint.id AS id',
        'checkpoint.version AS version',
        'checkpoint.createdAt AS createdAt',
        "CASE WHEN length(CAST(checkpoint.summary AS BLOB)) <= 512 THEN checkpoint.summary ELSE 'Full checkpoint summary is available in details' END AS summary",
        'checkpoint.tokensBefore AS tokensBefore',
        'checkpoint.summaryTokens AS summaryTokens',
        'checkpoint.retainedTokens AS retainedTokens',
        'checkpoint.tokensAfter AS tokensAfter',
        "CASE WHEN checkpoint.reason LIKE '%fallback%' THEN 1 ELSE 0 END AS fallbackUsed",
        "CASE WHEN json_valid(checkpoint.modelMetadata) THEN json_extract(checkpoint.modelMetadata,'$.backend') ELSE NULL END AS backend",
        "(SELECT count(*) FROM json_each(CASE WHEN json_valid(checkpoint.sourceReferences) THEN checkpoint.sourceReferences ELSE '[]' END) WHERE value LIKE 'message:%') AS sourceMessageCount",
        "(SELECT value FROM json_each(CASE WHEN json_valid(checkpoint.sourceReferences) THEN checkpoint.sourceReferences ELSE '[]' END) WHERE value LIKE 'message:%' AND length(value) <= 100 ORDER BY key DESC LIMIT 1) AS coveredReference",
        "length(COALESCE(checkpoint.summary,'')) AS summaryCharacters",
      ])
      .where('checkpoint.ownerType = :type AND checkpoint.ownerId = :id AND checkpoint.status = :status', {
        type: 'conversation',
        id: ownerId,
        status: 'completed',
      })
      .andWhere("checkpoint.summary IS NOT NULL AND checkpoint.summary != ''");
    if (beforeVersion !== undefined) query.andWhere('checkpoint.version < :version', { version: beforeVersion });
    const rows = await query
      .orderBy('checkpoint.version', 'DESC')
      .limit(count + 1)
      .getRawMany<Record<string, unknown>>();
    const createdAtColumn = this.checkpoints.metadata.findColumnWithPropertyName('createdAt')!;
    const checkpoints = rows
      .slice(0, count)
      .map((row) => {
        const backend = row.backend === 'acp' ? ('acp' as const) : ('model' as const);
        const anchor = typeof row.coveredReference === 'string' ? row.coveredReference.slice('message:'.length) : null;
        return {
          id: String(row.id),
          version: Number(row.version),
          summary: String(row.summary),
          createdAt: this.checkpoints.manager.connection.driver.prepareHydratedValue(row.createdAt, createdAtColumn) as Date,
          sourceMessageIds: anchor ? [anchor] : [],
          sourceMessageCount: Number(row.sourceMessageCount),
          coveredUntilMessageId: anchor,
          tokensBefore: Number(row.tokensBefore),
          summaryTokens: Number(row.summaryTokens),
          retainedTokens: Number(row.retainedTokens),
          tokensAfter: Number(row.tokensAfter),
          fallbackUsed: Boolean(row.fallbackUsed),
          backend,
          continuity: backend === 'acp' ? ('not_retransmitted' as const) : ('replaced' as const),
          detailAvailable: true,
          summaryCharacters: Number(row.summaryCharacters),
        };
      })
      .reverse();
    return { checkpoints, nextVersion: rows.length > count ? (checkpoints[0]?.version ?? null) : null };
  }

  async presentationRange(ownerId: string, checkpointId: string, field: 'summary' | 'sourceReferences', offset = 0, limitBytes = 16384) {
    if (
      !['summary', 'sourceReferences'].includes(field) ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isInteger(limitBytes) ||
      limitBytes < 4 ||
      limitBytes > 16384
    )
      throw new Error('CHECKPOINT_RANGE_INVALID');
    const [row] = await this.checkpoints.query(
      `SELECT length(COALESCE("${field}",'')) total, substr(COALESCE("${field}",''), ?, ?) text FROM context_checkpoint_entity WHERE id=? AND ownerType='conversation' AND ownerId=?`,
      [offset + 1, Math.floor(limitBytes / 4), checkpointId, ownerId],
    );
    if (!row) throw new Error('CHECKPOINT_NOT_IN_CONVERSATION');
    const consumed = Array.from(row.text as string).length;
    if (offset > Number(row.total)) throw new Error('CHECKPOINT_RANGE_OFFSET_INVALID');
    return {
      field,
      offset,
      nextOffset: offset + consumed < Number(row.total) ? offset + consumed : null,
      totalCharacters: Number(row.total),
      text: row.text as string,
      offsetUnit: 'unicode-code-points' as const,
    };
  }

  findByOwner(ownerType: ContextCheckpointOwnerType, ownerId: string): Promise<ContextCheckpointEntity[]> {
    return this.checkpoints.find({ where: { ownerType, ownerId }, order: { version: 'ASC', createdAt: 'ASC' } });
  }

  findByTrace(traceId: string): Promise<ContextCheckpointEntity[]> {
    return this.checkpoints.find({ where: { traceId }, order: { version: 'ASC', createdAt: 'ASC' } });
  }

  async linkResumeModelCall(checkpointId: string, modelCallId: string): Promise<void> {
    await this.checkpoints.update({ id: checkpointId, resumeModelCallId: IsNull() }, { resumeModelCallId: modelCallId });
  }

  private ownerKey(ownerType: ContextCheckpointOwnerType, ownerId: string): string {
    return `${ownerType}:${ownerId}`;
  }

  private findIdempotent(input: AppendContextCheckpointInput): Promise<ContextCheckpointEntity | null> {
    return this.checkpoints.findOne({
      where: {
        ownerType: input.ownerType,
        ownerId: input.ownerId,
        idempotencyKey: input.idempotencyKey,
      },
    });
  }

  private async appendAtomically(ownerKey: string, input: AppendContextCheckpointInput): Promise<ContextCheckpointEntity> {
    return runSerializedTransaction(this.dataSource, (manager) => this.appendWithManager(manager, ownerKey, input));
  }

  private async appendWithManager(manager: EntityManager, ownerKey: string, input: AppendContextCheckpointInput): Promise<ContextCheckpointEntity> {
    if (this.dataSource.hasMetadata?.(ExecutionTraceEntity)) {
      const traceIds = [...new Set([input.traceId, input.ownerType === 'execution' ? input.ownerId : null].filter((id): id is string => !!id))];
      for (const id of traceIds) {
        const trace = await manager.getRepository(ExecutionTraceEntity).findOneBy({ id });
        if (!trace) throw new Error('Checkpoint execution trace no longer exists');
        if (trace.taskId) await assertHistoryDiagnosticWriteAllowed(manager, trace.taskId);
      }
    }
    const checkpointRepository = manager.getRepository(ContextCheckpointEntity);
    const pointerRepository = manager.getRepository(ContextCheckpointPointerEntity);
    const sourceRepository = manager.getRepository(ContextCheckpointSourceEntity);
    const existing = await checkpointRepository.findOne({
      where: { ownerType: input.ownerType, ownerId: input.ownerId, idempotencyKey: input.idempotencyKey },
    });
    if (existing) return existing;
    const pointer = await pointerRepository.findOne({ where: { ownerKey, ownerType: input.ownerType, ownerId: input.ownerId } });
    const latest = await checkpointRepository.findOne({
      where: { ownerType: input.ownerType, ownerId: input.ownerId },
      order: { version: 'DESC' },
    });
    const status = input.status ?? 'completed';
    const sourceReferences = [...input.sourceReferences];
    const normalizedSources = await this.resolveSourceEvents(manager, input);
    const sourceSequences = normalizedSources
      .map((source) => source.sourceExecutionSequence)
      .filter((sequence): sequence is number => typeof sequence === 'number');
    const checkpoint = await checkpointRepository.save(
      checkpointRepository.create({
        ownerType: input.ownerType,
        ownerId: input.ownerId,
        version: (latest?.version ?? 0) + 1,
        previousCheckpointId: pointer?.activeCheckpointId ?? null,
        idempotencyKey: input.idempotencyKey,
        reason: input.reason,
        status,
        sourceReferences,
        sourceStartReference: sourceReferences.at(0) ?? null,
        sourceEndReference: sourceReferences.at(-1) ?? null,
        summary: input.summary ?? null,
        retainedSourceReferences: [...(input.retainedSourceReferences ?? [])],
        tokensBefore: input.tokensBefore ?? 0,
        summaryTokens: input.summaryTokens ?? 0,
        retainedTokens: input.retainedTokens ?? 0,
        tokensAfter: input.tokensAfter ?? (input.summaryTokens ?? 0) + (input.retainedTokens ?? 0),
        modelMetadata: input.modelMetadata ? this.redaction.sanitizeRecord(input.modelMetadata) : null,
        policyVersion: input.policyVersion ?? 'context-checkpoint/v1',
        traceId: input.traceId ?? null,
        contextSnapshotId: input.contextSnapshotId ?? null,
        traceEventId: input.traceEventId ?? null,
        modelCallId: input.modelCallId ?? null,
        resumeModelCallId: input.resumeModelCallId ?? null,
        sourceExecutionSequenceStart: sourceSequences.length ? Math.min(...sourceSequences) : null,
        sourceExecutionSequenceEnd: sourceSequences.length ? Math.max(...sourceSequences) : null,
        startedAt: new Date(),
        completedAt: status === 'completed' ? new Date() : null,
        failedAt: status === 'failed' ? new Date() : null,
        failure: input.failure ? this.redaction.sanitizeRecord({ error: input.failure }) : null,
      }),
    );

    if (normalizedSources.length) {
      await sourceRepository.save(normalizedSources.map((source, ordinal) => sourceRepository.create({ ...source, checkpointId: checkpoint.id, ordinal })));
    }

    if (status === 'completed') {
      await pointerRepository.save(
        pointerRepository.create({
          ...(pointer ?? {}),
          ownerKey,
          ownerType: input.ownerType,
          ownerId: input.ownerId,
          activeCheckpointId: checkpoint.id,
          activeVersion: checkpoint.version,
        }),
      );
    }
    return checkpoint;
  }

  private async resolveSourceEvents(
    manager: EntityManager,
    input: AppendContextCheckpointInput,
  ): Promise<NonNullable<AppendContextCheckpointInput['sources']>> {
    const sources = (input.sources ?? []).map((source) => ({ ...source }));
    if (!input.traceId || !sources.length) return sources;
    const sourceReferences = sources.map((source) => source.sourcePartId).filter((reference): reference is string => Boolean(reference));
    const messageIds = sources.map((source) => source.sourceMessageId).filter((id): id is string => Boolean(id));
    if (!sourceReferences.length && !messageIds.length) return sources;
    const events = await manager.getRepository(TraceEventEntity).find({
      where: [
        ...(sourceReferences.length ? [{ traceId: input.traceId, sourceReference: In(sourceReferences) }] : []),
        ...(messageIds.length ? [{ traceId: input.traceId, messageId: In(messageIds) }] : []),
      ],
      order: { sequence: 'ASC' },
    });
    for (const source of sources) {
      const event = events.find(
        (candidate) =>
          (source.sourcePartId && candidate.sourceReference === source.sourcePartId) ||
          (source.sourceMessageId && candidate.messageId === source.sourceMessageId),
      );
      if (event) {
        source.sourceEventId = event.id;
        source.sourceExecutionSequence = event.sequence;
      }
    }
    return sources;
  }

  private isRetryableSqliteWrite(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return /SQLITE_BUSY|database is locked|UNIQUE constraint failed/i.test(message);
  }

  private async serialize<T>(ownerKey: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.writeQueues.get(ownerKey) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(operation);
    this.writeQueues.set(ownerKey, next);
    try {
      return await next;
    } catch (error) {
      this.logger.warn(`context checkpoint write failed owner="${ownerKey}": ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    } finally {
      if (this.writeQueues.get(ownerKey) === next) this.writeQueues.delete(ownerKey);
    }
  }
}
