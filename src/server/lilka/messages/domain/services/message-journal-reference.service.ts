import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { DEFAULT_JOURNAL_PART_MAX_BYTES } from '@/server/lilka/messages/journal/application/services/journal-part-buffer';
import { replayStreamBudget, reserveStreamBytes, StreamCapacityError } from '@/server/shared/helpers/http/stream-resource-budget';
import { transportOwner } from '@/server/shared/helpers/http/transport-owner';
import { journalTranscriptReferenceFromParts } from '@/server/shared/helpers/journal-transcript-reference';
import { resolvePrivateMemoryPrincipal } from '@/server/shared/helpers/private-memory-principal.helper';
import type { JournalTranscriptReferencePart } from '@/server/shared/types/message-generation.type';
import { UserSettingsContract } from '../contracts/user-settings.contract';

export type MessageJournalReferenceInput = {
  messageId: string;
  conversationId?: string;
  taskId?: string;
  principalId?: string;
  projectId?: string | null;
  afterSequence?: number;
  afterPartIndex?: number;
  maxPageBytes?: number;
  representation?: 'canonical-raw' | 'journal-redacted';
};
export type MessageJournalReferencePage = {
  messageId: string;
  ownerId: string;
  source: JournalTranscriptReferencePart;
  representation: 'canonical-raw' | 'journal-redacted';
  parts: Array<{ sequence: number; partIndex: number; payload: Record<string, unknown> }>;
  nextCursor: { afterSequence: number; afterPartIndex: number } | null;
  done: boolean;
};
export class MessageJournalReferenceError extends Error {
  readonly code = 'MESSAGE_JOURNAL_REFERENCE_INVALID';
}
function invalid(reason: string): never {
  throw new MessageJournalReferenceError(reason);
}
const integer = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const callFilter = (prefix?: string) => ({ sql: prefix ? ' AND substr(c.idempotencyKey,1,?)=?' : '', params: prefix ? [prefix.length, prefix] : [] });
const boundedIdentity = (column: string, alias: string) => `CASE WHEN coalesce(length(CAST(${column} AS BLOB)),0)<=256 THEN ${column} ELSE NULL END ${alias}`;
const oversizedIdentity = (columns: string[]) => columns.map((column) => `coalesce(length(CAST(${column} AS BLOB)),0)>256`).join(' OR ');

async function scope(manager: EntityManager, input: MessageJournalReferenceInput, validateLedger = true) {
  if (Boolean(input.conversationId) === Boolean(input.taskId)) invalid('Exactly one message owner is required');
  if (
    [input.messageId, input.conversationId, input.taskId, input.principalId, input.projectId].some(
      (value) => value != null && (typeof value !== 'string' || value.length > 64),
    )
  )
    invalid('Invalid message owner identity');
  const messageFields = ['id', 'role', 'conversationId', 'taskId', 'stepId', 'actorUserId', 'generationRunId', 'executionId', 'modelCallId'];
  const [message] = await manager.query(
    `SELECT ${messageFields.map((field) => boundedIdentity(`m.${field}`, field)).join(',')},
    CASE WHEN length(CAST(m.streamParts AS BLOB))<=2048 THEN m.streamParts ELSE NULL END parts,
    length(CAST(m.streamParts AS BLOB)) sourceBytes,
    CASE WHEN length(CAST(m.streamParts AS BLOB))<=2048 THEN CASE WHEN json_valid(m.streamParts) THEN EXISTS(SELECT 1 FROM json_each(m.streamParts) ref WHERE json_extract(ref.value,'$.type')='journal-transcript-reference') ELSE 0 END ELSE NULL END hasReference,
    ${boundedIdentity('c.projectId', 'conversationProjectId')},${boundedIdentity('t.projectId', 'taskProjectId')},
    (${oversizedIdentity([...messageFields.map((field) => `m.${field}`), 'c.projectId', 't.projectId'])}) metadataOversize
    FROM message_entity m LEFT JOIN conversation_entity c ON c.id=m.conversationId LEFT JOIN task_entity t ON t.id=m.taskId WHERE m.id=?`,
    [input.messageId],
  );
  if (!message || message.metadataOversize || (input.conversationId ? message.conversationId !== input.conversationId : message.taskId !== input.taskId))
    invalid('Message does not belong to owner or exceeds metadata boundary');
  if (message.sourceBytes > 2048) throw new StreamCapacityError('Message reference metadata exceeds bounded reader capacity');
  if (!message.hasReference) return { message, source: null, callPrefix: undefined };
  if (message.role !== 'assistant') invalid('Journal reference requires canonical assistant');
  if (typeof message.parts !== 'string') invalid('Reference exceeds metadata boundary');
  const source = journalTranscriptReferenceFromParts(JSON.parse(message.parts));
  if (!source) invalid('Missing journal reference');
  if (message.executionId !== source.executionId || source.throughSequence === 0) invalid('Canonical reference trace or watermark invalid');
  if ((source.ownerKind === 'task') !== Boolean(input.taskId)) invalid('Reference owner kind mismatch');
  const traceFields = ['id', 'kind', 'conversationId', 'taskId', 'taskStepId', 'generationRunId', 'projectId', 'principalId'];
  const [trace] = await manager.query(
    `SELECT ${traceFields.map((field) => boundedIdentity(field, field)).join(',')},lastEventSequence,(${oversizedIdentity(traceFields)}) metadataOversize FROM execution_trace_entity WHERE id=?`,
    [source.executionId],
  );
  const projectId = input.taskId ? message.taskProjectId : message.conversationProjectId;
  if (
    !trace ||
    trace.metadataOversize ||
    trace.kind !== (input.taskId ? 'task' : 'conversation') ||
    (input.taskId ? trace.taskId !== input.taskId : trace.conversationId !== input.conversationId) ||
    (trace.projectId ?? null) !== (projectId ?? null) ||
    (!input.taskId && (message.generationRunId ?? null) !== (trace.generationRunId ?? null))
  )
    invalid('Reference trace ownership mismatch');
  if (input.projectId !== undefined && (input.projectId ?? null) !== (projectId ?? null)) invalid('Foreign project');
  if (message.actorUserId && trace.principalId !== message.actorUserId) invalid('Reference principal mismatch');
  if (input.principalId !== undefined && trace.principalId !== input.principalId) invalid('Foreign principal');
  const [anchor] = await manager.query(
    `SELECT ${boundedIdentity('id', 'id')},${boundedIdentity('executionId', 'executionId')},substr(stepId,1,128) stepId,substr(idempotencyKey,1,513) key,substr(phase,1,64) phase FROM execution_model_call_entity WHERE id=?`,
    [message.modelCallId],
  );
  if (!anchor || anchor.executionId !== source.executionId || anchor.phase === 'compaction') invalid('Canonical reference anchor call mismatch');
  if (
    !(
      await manager.query(
        'SELECT 1 present FROM response_part_batch_entity b JOIN trace_event_entity e ON e.id=b.eventId AND e.traceId=b.executionId AND e.modelCallId=b.modelCallId WHERE b.executionId=? AND b.modelCallId=? AND e.sequence<=? LIMIT 1',
        [source.executionId, anchor.id, source.throughSequence],
      )
    ).length
  )
    invalid('Reference anchor is outside watermark');
  if (!integer(source.throughSequence) || source.throughSequence > trace.lastEventSequence) invalid('Reference watermark exceeds durable trace');
  if (
    !(
      await manager.query(
        'SELECT 1 present FROM trace_event_entity e CROSS JOIN response_part_batch_entity b INDEXED BY IDX_response_part_batch_eventId ON b.eventId=e.id AND e.traceId=b.executionId AND e.modelCallId=b.modelCallId WHERE e.traceId=? AND e.sequence=? LIMIT 1',
        [source.executionId, source.throughSequence],
      )
    ).length
  )
    invalid('Reference watermark missing');
  let callPrefix: string | undefined;
  if (source.ownerKind === 'task') {
    const fields = ['id', 'taskId', 'stepId', 'role', 'actorUserId'];
    const [user] = await manager.query(
      `SELECT ${fields.map((field) => boundedIdentity(field, field)).join(',')},(${oversizedIdentity(fields)}) metadataOversize FROM message_entity WHERE id=?`,
      [source.taskInputMessageId],
    );
    if (!user || user.metadataOversize || user.role !== 'user' || user.taskId !== input.taskId || (user.stepId ?? null) !== (message.stepId ?? null))
      invalid('Task reference input ownership mismatch');
    if (user.actorUserId && user.actorUserId !== trace.principalId) invalid('Task reference input principal mismatch');
    const start = `task:${input.taskId}:step:`,
      ending = `:message:${source.taskInputMessageId}:backend:`;
    const position = typeof anchor?.key === 'string' ? anchor.key.indexOf(ending, start.length) : -1;
    const stepKey = position >= 0 ? anchor.key.slice(start.length, position) : '';
    const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
    if (
      !anchor ||
      anchor.executionId !== source.executionId ||
      !anchor.key.startsWith(start) ||
      !new RegExp(`^(?:agent:)?${uuid}$`, 'i').test(stepKey) ||
      anchor.stepId !== stepKey ||
      !/^\d+$/.test(anchor.key.slice(position + ending.length)) ||
      (message.stepId ? message.stepId !== stepKey : !stepKey.startsWith('agent:'))
    )
      invalid('Task reference anchor call mismatch');
    callPrefix = `${start}${stepKey}${ending}`;
  }
  if (validateLedger) {
    let boundaryRowid = 0;
    if (source.throughSequence > 0) {
      const filter = callFilter(callPrefix);
      const [watermark] = await manager.query(
        `SELECT b.rowid boundaryRowid FROM response_part_batch_entity b JOIN trace_event_entity e ON e.id=b.eventId AND e.traceId=b.executionId AND e.modelCallId=b.modelCallId JOIN execution_model_call_entity c ON c.id=b.modelCallId AND c.executionId=b.executionId WHERE b.executionId=? AND e.sequence=? AND c.phase<>'compaction'${filter.sql} LIMIT 1`,
        [source.executionId, source.throughSequence, ...filter.params],
      );
      if (!watermark) invalid('Reference watermark does not belong to message call family');
      boundaryRowid = watermark.boundaryRowid;
    }
    const family = callPrefix ? ' AND (b.messageId=? OR (c.id IS NOT NULL AND substr(c.idempotencyKey,1,?)=?) OR (c.id IS NULL AND b.messageId IS NULL))' : '';
    // A later unrelated step/attempt cannot invalidate an immutable old source.
    // Orphans at/before the pinned physical boundary remain fail-closed whenever
    // their message/call family is ours or cannot be proven to belong elsewhere.
    const [broken] = await manager.query(
      `SELECT count(*) n FROM response_part_batch_entity b LEFT JOIN trace_event_entity e ON e.id=b.eventId LEFT JOIN execution_model_call_entity c ON c.id=b.modelCallId WHERE b.executionId=? AND b.rowid<=? AND (c.id IS NULL OR c.phase<>'compaction')${family} AND (e.id IS NULL OR e.traceId<>b.executionId OR e.sequence<=?) AND (e.id IS NULL OR e.traceId<>b.executionId OR e.modelCallId IS NOT b.modelCallId OR c.id IS NULL OR c.executionId<>b.executionId)`,
      [source.executionId, boundaryRowid, ...(callPrefix ? [input.messageId, callPrefix.length, callPrefix] : []), source.throughSequence],
    );
    if (Number(broken.n)) invalid('Journal batch owner mismatch');
  }
  return { message, source, callPrefix };
}

/** Metadata preflight only; all referenced payload hydration stays in page callback. */
export async function preflightMessageJournalReference(manager: EntityManager, input: MessageJournalReferenceInput) {
  const release = reserveStreamBytes(replayStreamBudget, 16384);
  try {
    const { source, callPrefix } = await scope(manager, input);
    if (!source) return { source: null, bytes: 0, parts: 0, batches: 0 };
    const filter = callFilter(callPrefix);
    const body = input.representation === 'journal-redacted' ? 'b.body' : 'b.canonicalBody';
    const [stats] = await manager.query(
      `SELECT count(*) batches,coalesce(sum(length(CAST(${body} AS BLOB))),0) bytes,
    coalesce(sum(b.partIndexEnd-b.partIndexStart+1),0) parts,
    coalesce(sum(CASE WHEN b.purged OR ${body} IS NULL THEN 1 ELSE 0 END),0) unavailable
    FROM trace_event_entity e CROSS JOIN response_part_batch_entity b INDEXED BY IDX_response_part_batch_eventId ON b.eventId=e.id AND e.traceId=b.executionId AND e.modelCallId=b.modelCallId
    CROSS JOIN execution_model_call_entity c ON c.id=b.modelCallId AND c.executionId=b.executionId
    WHERE e.traceId=? AND e.sequence<=? AND c.phase<>'compaction'${filter.sql}`,
      [source.executionId, source.throughSequence, ...filter.params],
    );
    if (stats.unavailable) invalid('Referenced canonical journal was purged');
    if (!Number(stats.batches) || !Number(stats.parts)) invalid('Referenced canonical journal is empty');
    return { source, bytes: Number(stats.bytes), parts: Number(stats.parts), batches: Number(stats.batches) };
  } finally {
    release();
  }
}

/** Credit covers SELECT, decoding and the entire awaited downstream consumer. */
async function consumeMessageJournalReferencePage<T>(
  manager: EntityManager,
  input: MessageJournalReferenceInput,
  consume: (page: MessageJournalReferencePage) => Promise<T> | T,
  validateLedger: boolean,
): Promise<T> {
  const representation = input.representation ?? 'canonical-raw';
  if (!['canonical-raw', 'journal-redacted'].includes(representation)) invalid('Invalid transcript representation');
  const maxPageBytes = input.maxPageBytes ?? 16384;
  if (!integer(maxPageBytes) || maxPageBytes < 1024 || maxPageBytes > DEFAULT_JOURNAL_PART_MAX_BYTES) invalid('Invalid page byte limit');
  const after = input.afterSequence ?? 0;
  if (!integer(after) || (input.afterPartIndex !== undefined && (!integer(input.afterPartIndex) || after === 0))) invalid('Invalid page cursor');
  const release = reserveStreamBytes(replayStreamBudget, DEFAULT_JOURNAL_PART_MAX_BYTES * 8 + maxPageBytes * 4 + 4096);
  try {
    const { source, callPrefix } = await scope(manager, input, validateLedger);
    const filter = callFilter(callPrefix);
    if (!source) invalid('Message has no journal reference');
    if (after > source.throughSequence) invalid('Cursor exceeds reference watermark');
    if (after > 0) {
      const cursors = await manager.query(
        `SELECT b.partIndexStart,b.partIndexEnd FROM trace_event_entity e CROSS JOIN response_part_batch_entity b INDEXED BY IDX_response_part_batch_eventId ON b.eventId=e.id AND e.traceId=b.executionId AND e.modelCallId=b.modelCallId CROSS JOIN execution_model_call_entity c ON c.id=b.modelCallId AND c.executionId=b.executionId WHERE e.traceId=? AND e.sequence=? AND c.phase<>'compaction'${filter.sql} LIMIT 2`,
        [source.executionId, after, ...filter.params],
      );
      const cursor = cursors.length === 1 ? cursors[0] : undefined;
      if (!cursor || (input.afterPartIndex !== undefined && (input.afterPartIndex < cursor.partIndexStart || input.afterPartIndex > cursor.partIndexEnd)))
        invalid('Foreign or invalid batch cursor');
    }
    const bodyField = representation === 'canonical-raw' ? 'b.canonicalBody' : 'b.body';
    const digestField = representation === 'canonical-raw' ? 'b.canonicalDigest' : 'b.digest';
    const bytesField = representation === 'canonical-raw' ? 'b.canonicalByteLength' : 'b.byteLength';
    const rows = await manager.query(
      `SELECT substr(b.id,1,65) id,substr(b.modelCallId,1,65) modelCallId,b.partIndexStart,b.partIndexEnd,b.partCount,${bytesField} byteLength,substr(${digestField},1,65) digest,b.purged,e.sequence,
      CASE WHEN length(CAST(${bodyField} AS BLOB))<=${DEFAULT_JOURNAL_PART_MAX_BYTES} THEN ${bodyField} ELSE NULL END body,
      (SELECT prior.partIndexEnd FROM response_part_batch_entity prior CROSS JOIN trace_event_entity pe ON pe.id=prior.eventId AND pe.traceId=prior.executionId AND pe.modelCallId=prior.modelCallId WHERE prior.executionId=b.executionId AND prior.modelCallId=b.modelCallId AND prior.partIndexStart<b.partIndexStart AND prior.rowid<b.rowid AND pe.sequence<e.sequence ORDER BY prior.partIndexStart DESC LIMIT 1) previousEnd,
      EXISTS(SELECT 1 FROM response_part_batch_entity duplicate CROSS JOIN trace_event_entity de ON de.id=duplicate.eventId AND de.traceId=duplicate.executionId AND de.modelCallId=duplicate.modelCallId WHERE duplicate.executionId=b.executionId AND duplicate.modelCallId=b.modelCallId AND duplicate.partIndexStart=b.partIndexStart AND duplicate.rowid<b.rowid AND de.sequence<e.sequence) duplicateStart
      FROM trace_event_entity e CROSS JOIN response_part_batch_entity b INDEXED BY IDX_response_part_batch_eventId ON b.eventId=e.id AND e.traceId=b.executionId AND e.modelCallId=b.modelCallId
      CROSS JOIN execution_model_call_entity c ON c.id=b.modelCallId AND c.executionId=b.executionId
      WHERE e.traceId=? AND e.sequence>=? AND e.sequence<=? AND c.phase<>'compaction' AND
      (e.sequence>? OR (e.sequence=? AND b.partIndexEnd>?))${filter.sql} ORDER BY e.sequence,b.rowid LIMIT 1`,
      [source.executionId, after, source.throughSequence, after, after, input.afterPartIndex ?? Number.MAX_SAFE_INTEGER, ...filter.params],
    );
    const parts: MessageJournalReferencePage['parts'] = [];
    let encodedBytes = 1024;
    let nextCursor: MessageJournalReferencePage['nextCursor'] = null;
    for (const batch of rows) {
      if (
        batch.purged ||
        typeof batch.body !== 'string' ||
        Buffer.byteLength(batch.body) !== batch.byteLength ||
        createHash('sha256').update(batch.body).digest('hex') !== batch.digest
      )
        invalid('Journal body unavailable or digest invalid');
      const decoded = JSON.parse(batch.body);
      if (
        batch.duplicateStart ||
        !Array.isArray(decoded) ||
        decoded.length !== batch.partCount ||
        decoded.length !== batch.partIndexEnd - batch.partIndexStart + 1 ||
        batch.partIndexStart !== (batch.previousEnd === null ? 0 : batch.previousEnd + 1)
      )
        invalid('Journal batch range invalid');
      for (const [index, part] of decoded.entries()) {
        if (
          !part ||
          part.partIndex !== batch.partIndexStart + index ||
          typeof part.type !== 'string' ||
          !part.payload ||
          typeof part.payload !== 'object' ||
          Array.isArray(part.payload)
        )
          invalid('Journal part schema invalid');
        if (part.type === 'journal-transcript-reference' || part.payload.type === 'journal-transcript-reference')
          invalid('Nested journal reference is invalid');
        if (batch.sequence === after && part.partIndex <= (input.afterPartIndex ?? Number.MAX_SAFE_INTEGER)) continue;
        const value = { sequence: batch.sequence, partIndex: part.partIndex, payload: { ...part.payload, type: part.type } };
        const bytes = Buffer.byteLength(JSON.stringify(value)) + 1;
        if (bytes + 1024 > maxPageBytes) throw new StreamCapacityError('Journal reference part exceeds page capacity');
        if (encodedBytes + bytes > maxPageBytes) break;
        encodedBytes += bytes;
        parts.push(value);
        nextCursor = { afterSequence: batch.sequence, afterPartIndex: part.partIndex };
      }
    }
    let more = false;
    if (nextCursor)
      more = Boolean(
        (
          await manager.query(
            `SELECT 1 more FROM trace_event_entity e CROSS JOIN response_part_batch_entity b INDEXED BY IDX_response_part_batch_eventId ON b.eventId=e.id AND e.traceId=b.executionId AND e.modelCallId=b.modelCallId CROSS JOIN execution_model_call_entity c ON c.id=b.modelCallId AND c.executionId=b.executionId WHERE e.traceId=? AND e.sequence>=? AND e.sequence<=? AND c.phase<>'compaction' AND (e.sequence>? OR(e.sequence=? AND b.partIndexEnd>?))${filter.sql} LIMIT 1`,
            [
              source.executionId,
              nextCursor.afterSequence,
              source.throughSequence,
              nextCursor.afterSequence,
              nextCursor.afterSequence,
              nextCursor.afterPartIndex,
              ...filter.params,
            ],
          )
        ).length,
      );
    return await consume({
      messageId: input.messageId,
      ownerId: input.conversationId ?? input.taskId!,
      source,
      representation,
      parts,
      nextCursor: more ? nextCursor : null,
      done: !more,
    });
  } finally {
    release();
  }
}

/** Public isolated reads always validate the full pinned ledger. */
export async function withMessageJournalReferencePage<T>(
  manager: EntityManager,
  input: MessageJournalReferenceInput,
  consume: (page: MessageJournalReferencePage) => Promise<T> | T,
): Promise<T> {
  return consumeMessageJournalReferencePage(manager, input, consume, true);
}
/** Server-only read session: one full ledger inventory, immutable bound owner and
 * representation. Every page still rechecks current owner/reference/anchor and
 * validates its digest/range/cursor; no client can provide the private flag. */
export async function withMessageJournalReferenceReader<T>(
  manager: EntityManager,
  input: MessageJournalReferenceInput,
  consume: (reader: {
    inventory: Awaited<ReturnType<typeof preflightMessageJournalReference>>;
    withPage: <R>(cursor: { afterSequence?: number; afterPartIndex?: number }, sink: (page: MessageJournalReferencePage) => Promise<R> | R) => Promise<R>;
  }) => Promise<T> | T,
): Promise<T> {
  const release = reserveStreamBytes(replayStreamBudget, 16384);
  let active = true,
    busy = false,
    lastOperation: Promise<unknown> | undefined,
    operationFailure: unknown,
    operationFailed = false;
  let result: T | undefined,
    primary: unknown,
    failed = false;
  try {
    const bound = Object.freeze({ ...input });
    const inventory = await preflightMessageJournalReference(manager, bound);
    if (!inventory.source) invalid('Message has no journal reference');
    const source = JSON.stringify(inventory.source);
    const reader = Object.freeze({
      inventory: Object.freeze(inventory),
      withPage: <R>(cursor: { afterSequence?: number; afterPartIndex?: number }, sink: (page: MessageJournalReferencePage) => Promise<R> | R): Promise<R> => {
        if (!active) return Promise.reject(new MessageJournalReferenceError('Journal reader session closed'));
        if (busy) return Promise.reject(new MessageJournalReferenceError('Journal reader page already pending'));
        if (Object.keys(cursor).some((key) => !['afterSequence', 'afterPartIndex'].includes(key)))
          return Promise.reject(new MessageJournalReferenceError('Invalid reader cursor fields'));
        busy = true;
        const operation = consumeMessageJournalReferencePage(
          manager,
          { ...bound, ...cursor },
          async (page) => {
            if (JSON.stringify(page.source) !== source) invalid('Journal source changed during read');
            return sink(page);
          },
          false,
        );
        lastOperation = operation;
        void operation.then(
          () => {
            busy = false;
          },
          (error) => {
            busy = false;
            active = false;
            operationFailed = true;
            operationFailure = error;
          },
        );
        return operation;
      },
    });
    result = await consume(reader);
  } catch (error) {
    failed = true;
    primary = error;
  } finally {
    active = false;
    try {
      await lastOperation;
    } catch (error) {
      if (!failed) {
        failed = true;
        primary = error;
      }
    }
    if (operationFailed && !failed) {
      failed = true;
      primary = operationFailure;
    }
    release();
  }
  if (failed) throw primary;
  return result as T;
}

@Injectable()
export class MessageJournalReferenceService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly settings: UserSettingsContract,
  ) {}
  async page(input: MessageJournalReferenceInput) {
    const principalId = resolvePrivateMemoryPrincipal(await this.settings.getOrCreateDefault());
    const owner = transportOwner();
    return withMessageJournalReferencePage(this.dataSource.manager, { ...input, principalId, representation: 'journal-redacted' }, (page) => {
      owner?.assertOpen();
      if (owner) {
        const release = reserveStreamBytes(replayStreamBudget, Buffer.byteLength(JSON.stringify(page)) * 4 + 1024);
        try {
          owner.accept(page, release);
        } catch (error) {
          release();
          throw error;
        }
      }
      return page;
    });
  }
}
