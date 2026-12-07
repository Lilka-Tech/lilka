import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { boundedErrorDiagnostic } from '../runner/error-diagnostic.mjs';

/** Metadata-only SQL: never selects body/content/streamParts into JavaScript. */
export async function readNativePressureFailure(databasePath, conversationId) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  const bytes = (field) => `length(CAST(coalesce(${field},'') AS BLOB))`;
  try {
    db.exec('PRAGMA busy_timeout=500');
    const tableColumns = (table) =>
      new Set(
        db
          .query(`PRAGMA table_info(${table})`)
          .all()
          .map((column) => column.name),
      );
    const runColumns = tableColumns('conversation_generation_run_entity');
    const runError = runColumns.has('error') ? 'substr(error,1,1024) error,length(CAST(error AS BLOB)) errorBytes' : 'NULL error,NULL errorBytes';
    const runs = db
      .query(
        `SELECT substr(id,1,64) id,substr(status,1,64) status,substr(errorCode,1,128) errorCode,canResend,${runError} FROM conversation_generation_run_entity WHERE conversationId=? ORDER BY rowid DESC LIMIT 8`,
      )
      .all(conversationId);
    const messages = db
      .query(
        `SELECT substr(id,1,64) id,substr(role,1,32) role,substr(lifecycleStatus,1,32) lifecycleStatus,substr(generationRunId,1,64) generationRunId,${bytes('content')} contentBytes,${bytes('streamParts')} streamPartsBytes FROM message_entity WHERE conversationId=? ORDER BY rowid DESC LIMIT 8`,
      )
      .all(conversationId);
    const traces = db
      .query('SELECT substr(id,1,64) id,substr(status,1,64) status FROM execution_trace_entity WHERE conversationId=? ORDER BY rowid DESC LIMIT 8')
      .all(conversationId);
    const calls = tableColumns('execution_model_call_entity').size
      ? db
          .query(
            `SELECT substr(c.id,1,64) id,substr(c.executionId,1,64) executionId,substr(c.status,1,64) status,substr(c.phase,1,64) phase,c.nextPartIndex FROM execution_model_call_entity c JOIN execution_trace_entity t ON t.id=c.executionId WHERE t.conversationId=? ORDER BY c.rowid DESC LIMIT 8`,
          )
          .all(conversationId)
      : null;
    // Parse only bounded terminal diagnostic objects, never stream payloads or tool bodies.
    const events = tableColumns('trace_event_entity');
    const terminalErrors = events.has('payload')
      ? db
          .query(`SELECT substr(e.type,1,128) type,substr(e.modelCallId,1,64) modelCallId,e.sequence,
      length(CAST(e.payload AS BLOB)) payloadBytes,
      CASE WHEN length(CAST(e.payload AS BLOB))<=8192 AND json_valid(e.payload) THEN substr(CAST(json_extract(e.payload,'$.error') AS TEXT),1,1024) END error,
      CASE WHEN length(CAST(e.payload AS BLOB))<=8192 AND json_valid(e.payload) THEN substr(CAST(json_extract(e.payload,'$.message') AS TEXT),1,1024) END message,
      CASE WHEN length(CAST(e.payload AS BLOB))<=8192 AND json_valid(e.payload) THEN substr(CAST(json_extract(e.payload,'$.code') AS TEXT),1,128) END code
      FROM trace_event_entity e JOIN execution_trace_entity t ON t.id=e.traceId WHERE t.conversationId=? AND (e.type LIKE 'model.response.%' OR e.type LIKE 'lilka.generation.preparation.%' OR e.type LIKE '%failed' OR e.type LIKE '%error') ORDER BY e.rowid DESC LIMIT 8`)
          .all(conversationId)
      : null;
    const columns = new Set(
      db
        .query('PRAGMA table_info(response_part_batch_entity)')
        .all()
        .map((column) => column.name),
    );
    const privateColumns = columns.has('canonicalBody');
    const aggregate = db
      .query(
        `SELECT count(*) batches,coalesce(sum(${bytes('b.body')}),0) bodyBytes,coalesce(sum(${bytes('b.body')}),0) redactedBodyBytes,${privateColumns ? `coalesce(sum(${bytes('b.canonicalBody')}),0)` : 'NULL'} canonicalBodyBytes,coalesce(sum(b.partIndexEnd-b.partIndexStart+1),0) parts,min(b.partIndexStart) firstPartIndex,max(b.partIndexEnd) lastPartIndex FROM response_part_batch_entity b JOIN execution_trace_entity t ON t.id=b.executionId WHERE t.conversationId=?`,
      )
      .get(conversationId);
    const ranges = db
      .query(
        `SELECT substr(b.id,1,64) id,substr(b.modelCallId,1,64) modelCallId,b.partIndexStart,b.partIndexEnd,substr(b.digest,1,64) digest,${columns.has('canonicalDigest') ? 'substr(b.canonicalDigest,1,64)' : 'NULL'} canonicalDigest,${bytes('b.body')} bodyBytes,${privateColumns ? bytes('b.canonicalBody') : 'NULL'} canonicalBodyBytes FROM response_part_batch_entity b JOIN execution_trace_entity t ON t.id=b.executionId WHERE t.conversationId=? ORDER BY b.rowid DESC LIMIT 32`,
      )
      .all(conversationId);
    return {
      status: 'available',
      runs,
      messages,
      traces,
      calls,
      terminalErrors,
      journal: {
        ...aggregate,
        latestRanges: ranges,
        omittedRanges: Math.max(0, aggregate.batches - ranges.length),
        digestValidation: 'stored digest metadata only; success oracle independently recomputes SHA-256',
      },
      limits: { runs: 8, messages: 8, traces: 8, calls: 8, terminalErrors: 8, errorCharacters: 1024, errorJsonBytes: 8192, ranges: 32 },
      units: 'UTF-8 bytes via SQLite BLOB length; part indexes are per model call',
    };
  } finally {
    db.close();
  }
}
export async function captureNativePressureFailure(context, conversationId, fixture, stage, originalError) {
  const report = {
    status: 'failed',
    stage,
    originalError: boundedErrorDiagnostic(originalError),
    sql: null,
    resources: null,
    fixture: { acceptedTurns: fixture.acceptedSequence.length, eventCounts: {} },
  };
  for (const event of fixture.events) {
    const key = typeof event.type === 'string' ? event.type.slice(0, 64) : 'unknown';
    if (Object.hasOwn(report.fixture.eventCounts, key) || Object.keys(report.fixture.eventCounts).length < 32)
      report.fixture.eventCounts[key] = (report.fixture.eventCounts[key] ?? 0) + 1;
  }
  try {
    report.sql = await readNativePressureFailure(context.environment.env.LILKA_DATABASE_PATH, conversationId);
  } catch (error) {
    report.sql = { status: 'unavailable', error: boundedErrorDiagnostic(error) };
  }
  try {
    report.resources = {
      status: 'available',
      counters: await context.client.messageRouter.queryGenerationResourceDiagnostics.query(undefined, { signal: AbortSignal.timeout(2000) }),
    };
  } catch (error) {
    report.resources = { status: 'unavailable', error: boundedErrorDiagnostic(error) };
  }
  await writeFile(path.join(context.environment.paths.artifacts, 'acp-native-pressure-failure.json'), JSON.stringify(report, null, 2));
  return report;
}
