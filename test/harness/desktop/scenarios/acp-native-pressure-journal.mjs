import { createHash } from 'node:crypto';
/** Independent bounded oracle: one <=64KiB RAW batch at a time, no transcript array. */
export async function visitNativePressureJournal(databasePath, conversationId, oracle) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  let cursor = 0,
    batches = 0,
    parts = 0,
    canonicalBytes = 0,
    text = '';
  const next = new Map(),
    ledger = createHash('sha256');
  try {
    const [inventory] = db
      .query(`SELECT count(*) n FROM response_part_batch_entity b JOIN execution_trace_entity t ON t.id=b.executionId WHERE t.conversationId=?`)
      .all(conversationId);
    if (!inventory.n || inventory.n > 4096) throw Error('NATIVE_PRESSURE_BATCH_CAP');
    while (true) {
      const row = db
        .query(`SELECT b.rowid cursor,b.id,b.executionId,b.modelCallId,b.eventId,b.partIndexStart,b.partIndexEnd,b.partCount,b.canonicalDigest,b.canonicalByteLength,b.purged,
    CASE WHEN length(CAST(b.canonicalBody AS BLOB))<=65536 THEN b.canonicalBody END body,
    e.traceId eventTrace,e.modelCallId eventCall,e.sequence,c.executionId callTrace,c.phase
    FROM response_part_batch_entity b JOIN execution_trace_entity t ON t.id=b.executionId
    LEFT JOIN trace_event_entity e ON e.id=b.eventId LEFT JOIN execution_model_call_entity c ON c.id=b.modelCallId
    WHERE t.conversationId=? AND b.rowid>? ORDER BY b.rowid LIMIT 1`)
        .get(conversationId, cursor);
      if (!row) break;
      cursor = row.cursor;
      if (
        row.eventTrace !== row.executionId ||
        row.eventCall !== row.modelCallId ||
        row.callTrace !== row.executionId ||
        row.phase === 'compaction' ||
        !Number.isSafeInteger(row.sequence)
      )
        throw Error('NATIVE_PRESSURE_BATCH_OWNER');
      if (
        row.purged ||
        typeof row.body !== 'string' ||
        Buffer.byteLength(row.body) !== row.canonicalByteLength ||
        createHash('sha256').update(row.body).digest('hex') !== row.canonicalDigest
      )
        throw Error('NATIVE_PRESSURE_BATCH_DIGEST');
      canonicalBytes += row.canonicalByteLength;
      if (canonicalBytes > 64 * 1024 * 1024 || next.size > 16) throw Error('NATIVE_PRESSURE_LEDGER_CAP');
      const values = JSON.parse(row.body);
      if (
        !Array.isArray(values) ||
        values.length > 16 ||
        values.length !== row.partCount ||
        row.partIndexStart !== (next.get(row.modelCallId) ?? 0) ||
        row.partIndexEnd !== row.partIndexStart + values.length - 1
      )
        throw Error('NATIVE_PRESSURE_BATCH_RANGE');
      for (let i = 0; i < values.length; i++) {
        const part = values[i];
        if (part.partIndex !== row.partIndexStart + i || typeof part.type !== 'string' || !part.payload || typeof part.payload !== 'object')
          throw Error('NATIVE_PRESSURE_PART_IDENTITY');
        oracle.observe(part);
        parts++;
        if (['text', 'text-delta'].includes(part.type)) {
          text += part.payload.text ?? part.payload.textDelta ?? part.payload.delta ?? '';
          if (Buffer.byteLength(text) > 4096) throw Error('NATIVE_PRESSURE_NARRATIVE_CAP');
        }
      }
      next.set(row.modelCallId, row.partIndexEnd + 1);
      batches++;
      ledger.update(JSON.stringify([row.id, row.executionId, row.modelCallId, row.sequence, row.partIndexStart, row.partIndexEnd, row.canonicalDigest]));
    }
    if (batches !== inventory.n || text !== 'PRESSURE_ACP_PREFIXPRESSURE_ACP_FINAL') throw Error('NATIVE_PRESSURE_JOURNAL_COMPLETENESS');
    return {
      batches,
      parts,
      canonicalBytes,
      modelCalls: next.size,
      ledgerSha256: ledger.digest('hex'),
      text,
      counts: oracle.finish(),
      pageLimit: 1,
      maxBatchBytes: 65536,
    };
  } finally {
    db.close();
  }
}

export async function readNativePressureTerminal(databasePath, conversationId) {
  const { Database } = await import('bun:sqlite');
  const db = new Database(databasePath, { readonly: true });
  try {
    return {
      runs: db.query('SELECT id,status,errorCode FROM conversation_generation_run_entity WHERE conversationId=? ORDER BY rowid LIMIT 3').all(conversationId),
      messages: db
        .query(
          `SELECT id,role,CASE WHEN length(CAST(content AS BLOB))<=4096 THEN content END content,lifecycleStatus,generationRunId,CASE WHEN length(CAST(streamParts AS BLOB))<=2048 THEN streamParts END streamParts FROM message_entity WHERE conversationId=? ORDER BY rowid LIMIT 5`,
        )
        .all(conversationId),
    };
  } finally {
    db.close();
  }
}
