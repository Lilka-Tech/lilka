import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import {
  MessageJournalReferenceService,
  preflightMessageJournalReference,
  withMessageJournalReferencePage,
} from '@/server/lilka/messages/domain/services/message-journal-reference.service';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { replayStreamBudget } from '@/server/shared/helpers/http/stream-resource-budget';
import { createJournalReferenceFixture } from '../../fixtures/datasets/journal-reference';
import { nativePressureOutput } from '../acp-native-pressure-payload.mjs';

const input = (fixture: any) => ({
  messageId: fixture.messageId,
  ...(fixture.taskId ? { taskId: fixture.taskId } : { conversationId: fixture.conversationId }),
  principalId: fixture.principalId,
  projectId: fixture.projectId,
});

test('canonical file-SQLite reference pages preserve all Unicode tools exactly across intralot cursors', async () => {
  const fixture = await createJournalReferenceFixture();
  try {
    const preflight = await preflightMessageJournalReference(fixture.db.manager, input(fixture));
    expect(preflight.parts).toBe(32);
    expect(preflight.batches).toBe(2);
    expect(preflight.bytes).toBeGreaterThan(16384);
    const parts: any[] = [];
    let cursor: any = {},
      pages = 0;
    do {
      const page = await withMessageJournalReferencePage(fixture.db.manager, { ...input(fixture), ...cursor, maxPageBytes: 4096 }, (value) => value);
      expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThanOrEqual(4096);
      parts.push(...page.parts.map((part) => part.payload));
      pages++;
      if (page.done) break;
      cursor = page.nextCursor;
      if (pages > 20) throw Error('UNBOUNDED_PAGE_LOOP');
    } while (true);
    expect(pages).toBeGreaterThan(2);
    expect(parts).toEqual(fixture.parts);
  } finally {
    await fixture.close();
  }
});
test('4KiB results are batched adaptively below 64KiB including JSON overhead without reducing results', async () => {
  const parts = Array.from({ length: 40 }, (_, index) => ({
    type: 'tool-result',
    toolCallId: `pressure-native-${String(index).padStart(4, '0')}`,
    output: nativePressureOutput(index),
  }));
  const fixture = await createJournalReferenceFixture({ parts });
  try {
    expect(fixture.batches.length).toBeGreaterThan(2);
    expect(fixture.batches.reduce((count, batch) => count + batch.partIndexEnd - batch.partIndexStart + 1, 0)).toBe(40);
    for (const batch of fixture.batches) {
      expect(Buffer.byteLength(batch.body)).toBeLessThanOrEqual(65536);
      expect(Buffer.byteLength(batch.canonicalBody)).toBeLessThanOrEqual(65536);
    }
    expect((await preflightMessageJournalReference(fixture.db.manager, input(fixture))).parts).toBe(40);
  } finally {
    await fixture.close();
  }
});
test('page lease remains charged through asynchronous consumer and is released on consumer rejection', async () => {
  const fixture = await createJournalReferenceFixture();
  const before = replayStreamBudget.snapshot().usedBytes;
  try {
    let entered!: () => void, release!: () => void;
    const ready = new Promise<void>((resolve) => (entered = resolve)),
      held = new Promise<void>((resolve) => (release = resolve));
    const operation = withMessageJournalReferencePage(fixture.db.manager, input(fixture), async () => {
      entered();
      await held;
      throw Error('SINK_FAILED');
    });
    void operation.catch(() => {});
    await ready;
    expect(replayStreamBudget.snapshot().usedBytes).toBeGreaterThan(before);
    release();
    await expect(operation).rejects.toThrow('SINK_FAILED');
    expect(replayStreamBudget.snapshot().usedBytes).toBe(before);
  } finally {
    await fixture.close();
  }
});
test('message/owner/project/principal/watermark and foreign cursor are rejected without disclosure', async () => {
  const fixture = await createJournalReferenceFixture();
  try {
    for (const changed of [
      { conversationId: randomUUID() },
      { principalId: randomUUID() },
      { projectId: randomUUID() },
      { afterSequence: 999 },
      { afterSequence: 1, afterPartIndex: 999 },
    ])
      await expect(withMessageJournalReferencePage(fixture.db.manager, { ...input(fixture), ...changed }, () => undefined)).rejects.toThrow();
    const service = new MessageJournalReferenceService(fixture.db, { getOrCreateDefault: async () => ({ id: randomUUID() }) } as any);
    await expect(service.page({ messageId: fixture.messageId, conversationId: fixture.conversationId })).rejects.toThrow('Foreign principal');
    const malformed = { ...fixture.source, throughSequence: 999 };
    await fixture.db.query('UPDATE message_entity SET streamParts=? WHERE id=?', [JSON.stringify([malformed]), fixture.messageId]);
    await expect(preflightMessageJournalReference(fixture.db.manager, input(fixture))).rejects.toThrow('watermark');
  } finally {
    await fixture.close();
  }
});
test('new canonical references reject missing/foreign anchors, zero watermark and null principal as public wildcard', async () => {
  for (const mutation of ['trace', 'call', 'empty', 'null-principal', 'mixed']) {
    const fixture = await createJournalReferenceFixture();
    try {
      if (mutation === 'trace') await fixture.db.query('UPDATE message_entity SET executionId=? WHERE id=?', [randomUUID(), fixture.messageId]);
      if (mutation === 'call') await fixture.db.query('UPDATE message_entity SET modelCallId=? WHERE id=?', [randomUUID(), fixture.messageId]);
      if (mutation === 'empty')
        await fixture.db.query('UPDATE message_entity SET streamParts=? WHERE id=?', [
          JSON.stringify([{ ...fixture.source, throughSequence: 0 }]),
          fixture.messageId,
        ]);
      if (mutation === 'null-principal') await fixture.db.query('UPDATE execution_trace_entity SET principalId=NULL');
      if (mutation === 'mixed')
        await fixture.db.query('UPDATE message_entity SET streamParts=? WHERE id=?', [
          JSON.stringify([{ type: 'text-delta', text: 'legacy' }, fixture.source]),
          fixture.messageId,
        ]);
      await expect(preflightMessageJournalReference(fixture.db.manager, input(fixture))).rejects.toThrow();
    } finally {
      await fixture.close();
    }
  }
});
test('bad digest, noncontiguous ranges, purged payload and nested references fail closed and release credits', async () => {
  for (const mutation of ['digest', 'range', 'purged', 'nested']) {
    const fixture = await createJournalReferenceFixture({
      parts: mutation === 'nested' ? [{ type: 'journal-transcript-reference', ...{ executionId: randomUUID() } }] : undefined,
    });
    const before = replayStreamBudget.snapshot().usedBytes;
    try {
      if (mutation === 'digest') await fixture.db.query("UPDATE response_part_batch_entity SET canonicalDigest='corrupt'");
      if (mutation === 'range') await fixture.db.query('UPDATE response_part_batch_entity SET partIndexStart=9');
      if (mutation === 'purged') await fixture.db.query('UPDATE response_part_batch_entity SET purged=1,body=NULL');
      await expect(withMessageJournalReferencePage(fixture.db.manager, input(fixture), () => undefined)).rejects.toThrow();
      expect(replayStreamBudget.snapshot().usedBytes).toBe(before);
    } finally {
      await fixture.close();
    }
  }
});
test('oversize single part is explicit capacity and legacy metadata cannot trigger large JSON hydration', async () => {
  const fixture = await createJournalReferenceFixture({ parts: [{ type: 'text-delta', text: '界'.repeat(8000) }] });
  try {
    await expect(withMessageJournalReferencePage(fixture.db.manager, input(fixture), () => undefined)).rejects.toThrow('page capacity');
    await fixture.db.query('UPDATE message_entity SET streamParts=?', [JSON.stringify([{ type: 'text-delta', text: 'x'.repeat(100000) }])]);
    await expect(preflightMessageJournalReference(fixture.db.manager, input(fixture))).rejects.toThrow('metadata exceeds');
  } finally {
    await fixture.close();
  }
});
test('malformed multi-MiB identity columns fail before raw SQL text is materialized', async () => {
  const fixture = await createJournalReferenceFixture();
  try {
    await fixture.db.query('UPDATE message_entity SET actorUserId=? WHERE id=?', ['X'.repeat(9 * 1024 * 1024), fixture.messageId]);
    const manager: any = fixture.db.manager,
      query = manager.query.bind(manager);
    let largest = 0;
    manager.query = async (...args: any[]) => {
      const rows = await query(...args);
      for (const row of rows) for (const value of Object.values(row)) if (typeof value === 'string') largest = Math.max(largest, Buffer.byteLength(value));
      return rows;
    };
    await expect(preflightMessageJournalReference(manager, input(fixture))).rejects.toThrow('metadata boundary');
    expect(largest).toBeLessThanOrEqual(2048);
  } finally {
    await fixture.close();
  }
});
test('task references bind the input message/step and reject same trace foreign model-call family', async () => {
  const fixture = await createJournalReferenceFixture({ task: true });
  try {
    expect((await preflightMessageJournalReference(fixture.db.manager, input(fixture))).parts).toBe(32);
    await fixture.db.query('UPDATE execution_model_call_entity SET idempotencyKey=? WHERE id=?', [
      `task:${fixture.taskId}:step:${fixture.stepId}:message:${randomUUID()}:backend:1`,
      fixture.callId,
    ]);
    await expect(preflightMessageJournalReference(fixture.db.manager, input(fixture))).rejects.toThrow('anchor call');
    await fixture.db.query('UPDATE message_entity SET streamParts=? WHERE id=?', [
      JSON.stringify([{ ...fixture.source, taskInputMessageId: randomUUID() }]),
      fixture.messageId,
    ]);
    await expect(preflightMessageJournalReference(fixture.db.manager, input(fixture))).rejects.toThrow('input ownership');
  } finally {
    await fixture.close();
  }
});
test('immutable old source ignores malformed future batches but rejects its own orphan before watermark', async () => {
  for (const task of [false, true]) {
    const fixture = await createJournalReferenceFixture({ task });
    try {
      const before = await preflightMessageJournalReference(fixture.db.manager, input(fixture));
      await fixture.db.query(
        `INSERT INTO response_part_batch_entity(id,executionId,modelCallId,messageId,eventId,partIndexStart,partIndexEnd,partCount,byteLength,digest,body,canonicalBody,canonicalDigest,canonicalByteLength,purged,firstOccurredAt,lastOccurredAt)
        SELECT ?,executionId,?,?,NULL,32,47,partCount,byteLength,digest,body,canonicalBody,canonicalDigest,canonicalByteLength,purged,firstOccurredAt,lastOccurredAt FROM response_part_batch_entity WHERE id=?`,
        [randomUUID(), randomUUID(), randomUUID(), fixture.batches[0].id],
      );
      expect(await preflightMessageJournalReference(fixture.db.manager, input(fixture))).toEqual(before);
      expect((await withMessageJournalReferencePage(fixture.db.manager, input(fixture), (page) => page)).parts.length).toBeGreaterThan(0);
      await fixture.db.query('UPDATE response_part_batch_entity SET eventId=NULL WHERE id=?', [fixture.batches[0].id]);
      await expect(preflightMessageJournalReference(fixture.db.manager, input(fixture))).rejects.toThrow('batch owner mismatch');
    } finally {
      await fixture.close();
    }
  }
});
test('task with nullable step freezes agent step identity in the canonical anchor, not mutable task configuration', async () => {
  const fixture = await createJournalReferenceFixture({ task: true });
  try {
    const frozen = `agent:${randomUUID()}`;
    await fixture.db.query('UPDATE message_entity SET stepId=NULL WHERE taskId=?', [fixture.taskId]);
    await fixture.db.query('UPDATE execution_model_call_entity SET stepId=?,idempotencyKey=? WHERE id=?', [
      frozen,
      `task:${fixture.taskId}:step:${frozen}:message:${fixture.taskInputMessageId}:backend:1`,
      fixture.callId,
    ]);
    expect((await preflightMessageJournalReference(fixture.db.manager, input(fixture))).parts).toBe(32);
    await fixture.db.query('UPDATE message_entity SET modelCallId=? WHERE id=?', [randomUUID(), fixture.messageId]);
    await expect(preflightMessageJournalReference(fixture.db.manager, input(fixture))).rejects.toThrow('anchor call');
  } finally {
    await fixture.close();
  }
});
test('canonical message lifetime pins prevent actual retention purge until message removes its reference', async () => {
  const fixture = await createJournalReferenceFixture({ journalEntities: true });
  try {
    const journal = new ExecutionJournalService(
      fixture.db.getRepository(ExecutionModelCallEntity),
      fixture.db.getRepository(ResponsePartBatchEntity),
      { appendExecutionEventWithManager: async () => undefined } as any,
      new TraceRedactionService(),
      fixture.db,
    );
    expect(await journal.purgeResponseBodies({ projectId: fixture.projectId, olderThan: new Date('2100-01-01'), reason: 'fixture-ttl' })).toBe(0);
    expect((await preflightMessageJournalReference(fixture.db.manager, input(fixture))).parts).toBe(32);
    await fixture.db.query('UPDATE message_entity SET streamParts=NULL WHERE id=?', [fixture.messageId]);
    expect(await journal.purgeResponseBodies({ projectId: fixture.projectId, olderThan: new Date('2100-01-01'), reason: 'fixture-ttl' })).toBe(2);
    expect((await fixture.db.query('SELECT count(*) n FROM response_part_batch_entity WHERE purged=1 AND body IS NULL AND canonicalBody IS NULL'))[0].n).toBe(
      2,
    );
  } finally {
    await fixture.close();
  }
});
test('internal canonical RAW preserves exact tools while public API always declares and returns redacted journal', async () => {
  const raw = { type: 'tool-result', toolCallId: 'owned-tool', output: 'PRIVATE_RAW_TOKEN_π🙂漢字' };
  const redacted = { ...raw, output: '[redacted]' };
  const fixture = await createJournalReferenceFixture({ parts: [raw], redactedParts: [redacted] });
  try {
    const canonical = await withMessageJournalReferencePage(fixture.db.manager, input(fixture), (page) => page);
    expect(canonical.representation).toBe('canonical-raw');
    expect(canonical.parts[0].payload.output).toBe(raw.output);
    const service = new MessageJournalReferenceService(fixture.db, { getOrCreateDefault: async () => ({ id: fixture.principalId }) } as any);
    const publicPage = await service.page({ ...input(fixture), representation: 'canonical-raw' });
    expect(publicPage.representation).toBe('journal-redacted');
    expect(publicPage.parts[0].payload.output).toBe('[redacted]');
    expect(JSON.stringify(publicPage)).not.toContain('PRIVATE_RAW_TOKEN');
    await fixture.db.query('UPDATE response_part_batch_entity SET canonicalBody=NULL,canonicalDigest=NULL');
    await expect(withMessageJournalReferencePage(fixture.db.manager, input(fixture), () => undefined)).rejects.toThrow('body unavailable');
    await expect(preflightMessageJournalReference(fixture.db.manager, input(fixture))).rejects.toThrow('purged');
  } finally {
    await fixture.close();
  }
});
test('server reader validates ledger once, rechecks owner each page and refuses escaped session or caller scope flags', async () => {
  const { withMessageJournalReferenceReader } = await import('@/server/lilka/messages/domain/services/message-journal-reference.service');
  const f = await createJournalReferenceFixture();
  const queries: string[] = [];
  const manager = {
    query: async (sql: string, args: any[]) => {
      queries.push(sql);
      return f.db.manager.query(sql, args);
    },
  } as any;
  let escaped: any;
  try {
    await expect(
      withMessageJournalReferenceReader(manager, { ...input(f), maxPageBytes: 4096 }, async (reader) => {
        escaped = reader;
        let cursor = {};
        let count = 0;
        while (true) {
          const next = await reader.withPage(cursor, (page) => {
            count += page.parts.length;
            return page.nextCursor;
          });
          if (!next) break;
          cursor = next;
        }
        expect(count).toBe(32);
        expect(queries.filter((q) => q.includes('SELECT count(*) n FROM response_part_batch_entity b LEFT JOIN'))).toHaveLength(1);
        await expect(reader.withPage({ conversationId: randomUUID() } as any, () => true)).rejects.toThrow('cursor fields');
        await f.db.query('UPDATE message_entity SET actorUserId=? WHERE id=?', [randomUUID(), f.messageId]);
        await expect(reader.withPage({}, () => true)).rejects.toThrow();
      }),
    ).rejects.toThrow();
    await expect(escaped.withPage({}, () => true)).rejects.toThrow('session closed');
  } finally {
    await f.close();
  }
});
for (const corruption of ['reversed', 'overlap', 'same-start', 'future'] as const)
  test(`indexed committed predecessor rejects ${corruption} without losing cursor-middle valid parts`, async () => {
    const f = await createJournalReferenceFixture({ journalEntities: true });
    try {
      const service = new ExecutionJournalService(
        f.db.getRepository(ExecutionModelCallEntity),
        f.db.getRepository(ResponsePartBatchEntity),
        {} as any,
        new TraceRedactionService(),
        f.db,
      );
      let count = 0;
      await service.visitCommittedConversationParts(
        f.executionId,
        () => {
          count++;
        },
        { throughSequence: f.source.throughSequence, canonical: true },
      );
      expect(count).toBe(32);
      if (corruption === 'same-start') await f.db.query('UPDATE response_part_batch_entity SET partIndexStart=0 WHERE id=?', [f.batches[1].id]);
      if (corruption === 'overlap') await f.db.query('UPDATE response_part_batch_entity SET partIndexEnd=20 WHERE id=?', [f.batches[0].id]);
      if (corruption === 'reversed') await f.db.query('UPDATE trace_event_entity SET sequence=sequence+10 WHERE id=?', [f.batches[0].eventId]);
      if (corruption === 'future') await f.db.query('UPDATE response_part_batch_entity SET partIndexStart=32,partIndexEnd=47 WHERE id=?', [f.batches[1].id]);
      await expect(service.visitCommittedConversationParts(f.executionId, () => {}, { throughSequence: 100, canonical: true })).rejects.toThrow();
    } finally {
      await f.close();
    }
  });
test('4002 real SQLite batches use sequence seek and indexed predecessor; timings are descriptive only', async () => {
  const { createHash } = await import('node:crypto');
  const f = await createJournalReferenceFixture({ journalEntities: true });
  try {
    await f.db.transaction(async (manager) => {
      await manager.query('DELETE FROM response_part_batch_entity');
      await manager.query('DELETE FROM trace_event_entity');
      const output = nativePressureOutput(0);
      for (let index = 0; index < 4002; index++) {
        const eventId = randomUUID(),
          body = JSON.stringify([{ partIndex: index, type: 'tool-result', payload: { toolCallId: `bench-${index}`, output } }]),
          digest = createHash('sha256').update(body).digest('hex');
        await manager.query("INSERT INTO trace_event_entity(id,traceId,sequence,type,modelCallId,occurredAt) VALUES(?,?,?,'response.part',?,'2026-10-21')", [
          eventId,
          f.executionId,
          index + 1,
          f.callId,
        ]);
        await manager.query(
          'INSERT INTO response_part_batch_entity(id,executionId,modelCallId,eventId,partIndexStart,partIndexEnd,partCount,byteLength,digest,body,canonicalBody,canonicalDigest,canonicalByteLength,purged,firstOccurredAt,lastOccurredAt) VALUES(?,?,?,?,?,?,1,?,?,?,?,?,?,0,?,?)',
          [
            randomUUID(),
            f.executionId,
            f.callId,
            eventId,
            index,
            index,
            Buffer.byteLength(body),
            digest,
            body,
            body,
            digest,
            Buffer.byteLength(body),
            '2026-10-21',
            '2026-10-21',
          ],
        );
      }
      await manager.query('UPDATE execution_trace_entity SET lastEventSequence=4002 WHERE id=?', [f.executionId]);
    });
    const old = `SELECT b.rowid cursor FROM response_part_batch_entity b JOIN execution_model_call_entity c ON c.id=b.modelCallId AND c.executionId=b.executionId JOIN trace_event_entity e ON e.id=b.eventId AND e.traceId=b.executionId WHERE b.executionId=? AND c.phase<>'compaction' AND b.rowid>? AND e.sequence<=? ORDER BY b.rowid LIMIT 4`;
    const next = `SELECT b.rowid cursor,e.sequence FROM trace_event_entity e JOIN response_part_batch_entity b ON b.eventId=e.id AND b.executionId=e.traceId AND b.modelCallId=e.modelCallId JOIN execution_model_call_entity c ON c.id=b.modelCallId AND c.executionId=b.executionId WHERE e.traceId=? AND e.sequence>=? AND e.sequence<=? AND (e.sequence>? OR b.rowid>?) AND c.phase<>'compaction' ORDER BY e.sequence,b.rowid LIMIT 4`;
    const oldPlan = await f.db.query('EXPLAIN QUERY PLAN ' + old, [f.executionId, 0, 4002]),
      newPlan = await f.db.query('EXPLAIN QUERY PLAN ' + next, [f.executionId, 0, 4002, 0, 0]);
    expect(oldPlan.some((row: any) => /TEMP B-TREE FOR ORDER BY/.test(row.detail))).toBe(true);
    expect(newPlan.some((row: any) => /sequence[><]/.test(row.detail))).toBe(true);
    const started = performance.now();
    let cursor = 0;
    for (;;) {
      const rows = await f.db.query(old, [f.executionId, cursor, 4002]);
      if (!rows.length) break;
      cursor = rows.at(-1).cursor;
    }
    const oldMs = performance.now() - started;
    const begin = performance.now();
    let seq = 0;
    cursor = 0;
    for (;;) {
      const rows = await f.db.query(next, [f.executionId, seq, 4002, seq, cursor]);
      if (!rows.length) break;
      seq = rows.at(-1).sequence;
      cursor = rows.at(-1).cursor;
    }
    const newMs = performance.now() - begin;
    const { JournalVisitorV30 } = await import('../../fixtures/datasets/journal-visitor-v30');
    const service = new ExecutionJournalService(
      f.db.getRepository(ExecutionModelCallEntity),
      f.db.getRepository(ResponsePartBatchEntity),
      {} as any,
      new TraceRedactionService(),
      f.db,
    );
    const traversals = [];
    const actualQuery = f.db.query.bind(f.db);
    for (const [version, visitor] of [
      ['V30', new JournalVisitorV30(f.db)],
      ['V31', service],
    ] as const) {
      let queryCount = 0,
        wireBodyBytes = 0,
        count = 0;
      const transcript = createHash('sha256');
      (f.db as any).query = async (...args: any[]) => {
        queryCount++;
        const rows = await (actualQuery as any)(...args);
        for (const row of rows) if (typeof row.body === 'string') wireBodyBytes += Buffer.byteLength(row.body);
        return rows;
      };
      const cpu = process.cpuUsage(),
        wall = performance.now();
      try {
        await visitor.visitCommittedConversationParts(
          f.executionId,
          (part) => {
            count++;
            transcript.update(JSON.stringify(part));
          },
          { throughSequence: 4002, canonical: true },
        );
      } finally {
        (f.db as any).query = actualQuery;
      }
      traversals.push({
        version,
        parts: count,
        sha256: transcript.digest('hex'),
        queryCount,
        wireBodyBytes,
        wallMs: performance.now() - wall,
        cpuMicroseconds: process.cpuUsage(cpu),
        processPeakMaxRss: process.resourceUsage().maxRSS,
      });
    }
    const { withMessageJournalReferenceReader } = await import('@/server/lilka/messages/domain/services/message-journal-reference.service');
    await f.db.query('UPDATE message_entity SET streamParts=? WHERE id=?', [JSON.stringify([{ ...f.source, throughSequence: 4002 }]), f.messageId]);
    const { withMessageJournalReferenceReader: oldReader } = await import('../../fixtures/datasets/journal-reader-before-v31');
    const sessionTraversals = [];
    for (const [version, readSession] of [
      ['before-four-query-fix', oldReader],
      ['V31', withMessageJournalReferenceReader],
    ] as const) {
      let sessionQueries = 0,
        sessionParts = 0,
        sessionBodyBytes = 0;
      const sessionSql = new Map<string, any>();
      const sessionHash = createHash('sha256');
      (f.db as any).query = async (...args: any[]) => {
        sessionQueries++;
        const started = performance.now();
        const rows = await (actualQuery as any)(...args);
        const key = createHash('sha256').update(args[0]).digest('hex').slice(0, 12),
          bucket = sessionSql.get(key) ?? { count: 0, wallMs: 0, sql: args[0], parameters: args[1] };
        bucket.count++;
        bucket.wallMs += performance.now() - started;
        sessionSql.set(key, bucket);
        for (const row of rows) if (typeof row.body === 'string') sessionBodyBytes += Buffer.byteLength(row.body);
        return rows;
      };
      const sessionCpu = process.cpuUsage(),
        sessionWall = performance.now();
      try {
        await readSession(f.db.manager, input(f), async (reader) => {
          let cursor = {};
          for (;;) {
            const next = await reader.withPage(cursor, (page) => {
              for (const part of page.parts) {
                sessionParts++;
                sessionHash.update(JSON.stringify(part.payload));
              }
              return page.nextCursor;
            });
            if (!next) break;
            cursor = next;
          }
        });
      } finally {
        (f.db as any).query = actualQuery;
      }
      for (const value of sessionSql.values()) value.plan = await actualQuery('EXPLAIN QUERY PLAN ' + value.sql, value.parameters);
      const sessionTraversal = {
        version,
        queryCount: sessionQueries,
        queriesBySql: [...sessionSql.values()].sort((a, b) => b.wallMs - a.wallMs),
        parts: sessionParts,
        wireBodyBytes: sessionBodyBytes,
        wallMs: performance.now() - sessionWall,
        cpuMicroseconds: process.cpuUsage(sessionCpu),
        sha256: sessionHash.digest('hex'),
        processPeakMaxRss: process.resourceUsage().maxRSS,
      };
      expect(sessionParts).toBe(4002);
      expect(sessionTraversal.sha256).toBe(traversals[1].sha256);
      sessionTraversals.push(sessionTraversal);
    }
    expect(sessionTraversals[0].sha256).toBe(sessionTraversals[1].sha256);
    expect(sessionTraversals[0].queryCount).toBe(sessionTraversals[1].queryCount);
    expect(traversals[0].parts).toBe(4002);
    expect(traversals[1].parts).toBe(4002);
    expect(traversals[0].sha256).toBe(traversals[1].sha256);
    expect(traversals[0].wireBodyBytes).toBe(traversals[1].wireBodyBytes);
    expect(traversals[0].queryCount).toBe(9006);
    expect(traversals[1].queryCount).toBe(1002);

    await f.db.query("INSERT INTO message_entity(id,role,content,conversationId,generationRunId,actorUserId) VALUES(?,'user','\"bench\"',?,?,?)", [
      randomUUID(),
      f.conversationId,
      f.generationRunId,
      f.principalId,
    ]);
    const { JournalTranscriptSourceService } = await import('@/server/lilka/messages/domain/services/journal-transcript-source.service');
    const factoryQueries: any[] = [];
    let factoryQueryCount = 0;
    (f.db as any).query = async (...args: any[]) => {
      factoryQueryCount++;
      const started = performance.now();
      const rows = await (actualQuery as any)(...args);
      if (!args[0].includes('AS eventSequence')) factoryQueries.push({ sql: args[0], parameters: args[1], wallMs: performance.now() - started });
      return rows;
    };
    const factoryWall = performance.now(),
      factoryCpu = process.cpuUsage();
    let capture: any;
    try {
      capture = await new JournalTranscriptSourceService(f.db, service).capture(
        f.executionId,
        { ownerKind: 'conversation', conversationId: f.conversationId!, generationRunId: f.generationRunId!, principalId: f.principalId },
        () => {},
      );
    } finally {
      (f.db as any).query = actualQuery;
    }
    const factoryTraversal = {
      wallMs: performance.now() - factoryWall,
      cpuMicroseconds: process.cpuUsage(factoryCpu),
      queryCount: factoryQueryCount,
      parts: capture.partCount,
      metadataQueries: factoryQueries,
    };
    expect(capture.partCount).toBe(4002);
    for (const query of factoryQueries) query.plan = await actualQuery('EXPLAIN QUERY PLAN ' + query.sql, query.parameters);
    const oldBody = old.replace(
      'SELECT b.rowid cursor',
      'SELECT b.rowid cursor,CASE WHEN length(CAST(b.canonicalBody AS BLOB))<=65536 THEN b.canonicalBody END body',
    );
    const nextBody = next
      .replace('SELECT b.rowid cursor', 'SELECT b.rowid cursor,CASE WHEN length(CAST(b.canonicalBody AS BLOB))<=65536 THEN b.canonicalBody END body')
      .replace('FROM trace_event_entity e JOIN response_part_batch_entity b', 'FROM trace_event_entity e CROSS JOIN response_part_batch_entity b')
      .replace('JOIN execution_model_call_entity c', 'CROSS JOIN execution_model_call_entity c');
    const bodyPlans = {
      old: await f.db.query('EXPLAIN QUERY PLAN ' + oldBody, [f.executionId, 0, 4002]),
      keyset: await f.db.query('EXPLAIN QUERY PLAN ' + nextBody, [f.executionId, 0, 4002, 0, 0]),
    };
    expect(bodyPlans.keyset.some((r: any) => /TEMP B-TREE FOR ORDER BY/.test(r.detail))).toBe(false);
    const samples = [];
    for (const offset of [0, 2000, 3998]) {
      const [bound] = await f.db.query('SELECT rowid cursor FROM response_part_batch_entity ORDER BY rowid LIMIT 1 OFFSET ?', [offset]);
      for (const mode of ['old', 'keyset']) {
        const cpu = process.cpuUsage(),
          wall = performance.now();
        const values = await f.db.query(
          mode === 'old' ? oldBody : nextBody,
          mode === 'old' ? [f.executionId, bound.cursor - 1, 4002] : [f.executionId, offset, 4002, offset, bound.cursor - 1],
        );
        samples.push({
          mode,
          offset,
          wallMs: performance.now() - wall,
          cpuMicroseconds: process.cpuUsage(cpu),
          returnedBodyBytes: values.reduce((n: number, r: any) => n + Buffer.byteLength(r.body), 0),
          processPeakMaxRss: process.resourceUsage().maxRSS,
        });
        expect(values.length).toBe(4);
      }
    }
    console.log(
      JSON.stringify({
        kind: 'private-sqlite-keyset-descriptive',
        batches: 4002,
        rawResultBytes: 4002 * 4096,
        metadataOldMs: oldMs,
        metadataKeysetMs: newMs,
        oldPlan,
        newPlan,
        bodyPlans,
        bodySamples: samples,
        actualTypeOrmTraversals: traversals,
        actualReaderSessionTraversals: sessionTraversals,
        actualFactoryCapture: factoryTraversal,
        rssScope: 'process cumulative peak, includes fixture; not attributable query delta',
        fullBodyTraversalBeforeAfter: true,
        fullTraversalScope: 'actual TypeORM visitor and reader session comparators',
        sqlBodyTemplateSamplesCoverWholeTraversal: false,
        causalPerformanceGate: false,
      }),
    );
  } finally {
    await f.close();
  }
}, 90000);
test('future-sequence predecessor with earlier rowid cannot authorize a missing pinned prefix', async () => {
  const f = await createJournalReferenceFixture({ journalEntities: true });
  try {
    await f.db.query('UPDATE trace_event_entity SET sequence=6 WHERE id=?', [f.batches[0].eventId]);
    await f.db.query('UPDATE trace_event_entity SET sequence=5 WHERE id=?', [f.batches[1].eventId]);
    await f.db.query('UPDATE execution_trace_entity SET lastEventSequence=6 WHERE id=?', [f.executionId]);
    await f.db.query('UPDATE message_entity SET streamParts=? WHERE id=?', [JSON.stringify([{ ...f.source, throughSequence: 5 }]), f.messageId]);
    for (const representation of ['canonical-raw', 'journal-redacted'] as const)
      await expect(withMessageJournalReferencePage(f.db.manager, { ...input(f), representation }, () => true)).rejects.toThrow('range');
    const service = new ExecutionJournalService(
      f.db.getRepository(ExecutionModelCallEntity),
      f.db.getRepository(ResponsePartBatchEntity),
      {} as any,
      new TraceRedactionService(),
      f.db,
    );
    await expect(service.visitCommittedConversationParts(f.executionId, () => {}, { throughSequence: 5, canonical: true })).rejects.toThrow('NONCONTIGUOUS');
  } finally {
    await f.close();
  }
});
test('reader owns an unawaited sink until actual settlement and rejects a second concurrent page', async () => {
  const { withMessageJournalReferenceReader } = await import('@/server/lilka/messages/domain/services/message-journal-reference.service');
  const f = await createJournalReferenceFixture();
  const before = replayStreamBudget.snapshot().usedBytes;
  let release!: () => void, entered!: () => void;
  const held = new Promise<void>((r) => (release = r)),
    ready = new Promise<void>((r) => (entered = r));
  let settled = false,
    escaped: any;
  try {
    const wrapper = withMessageJournalReferenceReader(f.db.manager, input(f), async (reader) => {
      escaped = reader;
      void reader.withPage({}, async () => {
        entered();
        await held;
      });
      await ready;
      await expect(reader.withPage({}, () => true)).rejects.toThrow('already pending');
      return 1;
    }).finally(() => {
      settled = true;
    });
    await ready;
    await new Promise((r) => setTimeout(r, 5));
    expect(settled).toBe(false);
    expect(replayStreamBudget.snapshot().usedBytes).toBeGreaterThan(before + 16384);
    release();
    expect(await wrapper).toBe(1);
    expect(replayStreamBudget.snapshot().usedBytes).toBe(before);
    await expect(escaped.withPage({}, () => true)).rejects.toThrow('session closed');
  } finally {
    release?.();
    await f.close();
  }
});
test('visitor retains page credit through awaited callback rejection and releases after settlement', async () => {
  const f = await createJournalReferenceFixture({ journalEntities: true });
  const before = replayStreamBudget.snapshot().usedBytes;
  let release!: () => void, entered!: () => void;
  const held = new Promise<void>((r) => (release = r)),
    ready = new Promise<void>((r) => (entered = r));
  let settled = false;
  try {
    const service = new ExecutionJournalService(
      f.db.getRepository(ExecutionModelCallEntity),
      f.db.getRepository(ResponsePartBatchEntity),
      {} as any,
      new TraceRedactionService(),
      f.db,
    );
    const operation = service
      .visitCommittedConversationParts(
        f.executionId,
        async () => {
          entered();
          await held;
          throw Error('OWNED_SINK_FAILURE');
        },
        { throughSequence: f.source.throughSequence, canonical: true },
      )
      .finally(() => {
        settled = true;
      });
    void operation.catch(() => undefined);
    await ready;
    expect(settled).toBe(false);
    expect(replayStreamBudget.snapshot().usedBytes).toBeGreaterThan(before);
    release();
    await expect(operation).rejects.toThrow('OWNED_SINK_FAILURE');
    expect(replayStreamBudget.snapshot().usedBytes).toBe(before);
  } finally {
    release?.();
    await f.close();
  }
});
test('resumed cursor rejects duplicate event batches with a bounded two-row identity query', async () => {
  const f = await createJournalReferenceFixture();
  let returned = 0;
  try {
    await f.db.query('UPDATE response_part_batch_entity SET eventId=? WHERE id=?', [f.batches[0].eventId, f.batches[1].id]);
    await f.db.query('UPDATE message_entity SET streamParts=? WHERE id=?', [JSON.stringify([{ ...f.source, throughSequence: 1 }]), f.messageId]);
    const manager = {
      query: async (sql: string, args: any[]) => {
        const rows = await f.db.manager.query(sql, args);
        if (sql.includes('SELECT b.partIndexStart,b.partIndexEnd')) {
          expect(sql).toContain('LIMIT 2');
          returned = rows.length;
        }
        return rows;
      },
    } as any;
    await expect(withMessageJournalReferencePage(manager, { ...input(f), afterSequence: 1, afterPartIndex: 0 }, () => true)).rejects.toThrow('cursor');
    expect(returned).toBe(2);
  } finally {
    await f.close();
  }
});
test('missing required event lookup index fails closed instead of falling back to a dense scan', async () => {
  const f = await createJournalReferenceFixture();
  try {
    await f.db.query('DROP INDEX IDX_response_part_batch_eventId');
    await expect(withMessageJournalReferencePage(f.db.manager, input(f), () => true)).rejects.toThrow('IDX_response_part_batch_eventId');
  } finally {
    await f.close();
  }
});
