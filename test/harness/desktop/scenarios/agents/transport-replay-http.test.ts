/** Private integration fixture: Private real SQLite, real service, actual Fastify/tRPC adapter. */
import { expect, test } from 'bun:test';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { initTRPC } from '@trpc/server';
import { fastifyTRPCPlugin } from '@trpc/server/adapters/fastify';
import Fastify from 'fastify';
import type { Database } from 'sqlite3';
import { DataSource } from 'typeorm';
import { SqliteDriver } from 'typeorm/driver/sqlite/SqliteDriver';
import type { ConversationGenerationRunEntity } from '@/server/lilka/messages/domain/entities/conversation-generation-run.entity';
import { ConversationGenerationRunRepository } from '@/server/lilka/messages/domain/repositories/conversation-generation-run.repository';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { ExecutionModelCallEntity } from '@/server/lilka/messages/journal/domain/entities/execution-model-call.entity';
import { ExecutionTraceEntity } from '@/server/lilka/messages/journal/domain/entities/execution-trace.entity';
import { ResponsePartBatchEntity } from '@/server/lilka/messages/journal/domain/entities/response-part-batch.entity';
import { TraceEventEntity } from '@/server/lilka/messages/journal/domain/entities/trace-event.entity';
import { TraceRedactionService } from '@/server/lilka/messages/journal/domain/services/trace-redaction.service';
import { wrapTransportTransformer } from '@/server/shared/helpers/http/http-frame-ledger';
import { installHttpOwnership } from '@/server/shared/helpers/http/install-http-ownership';
import { desktopStreamBudget, replayStreamBudget } from '@/server/shared/helpers/http/stream-resource-budget';
import { TransportOwner, transportOwner, transportSnapshot } from '@/server/shared/helpers/http/transport-owner';
import { TransportResourceMiddleware } from '@/server/shared/helpers/http/transport-resource.middleware';
import type { UUID } from '@/server/shared/types/uuid';

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}
/** Inert collaborators fail if the actual readReplayPage calls unrelated inference/memory paths. */
function forbidden<T>(): T {
  return new Proxy(
    {},
    {
      get(target, key) {
        if (Object.hasOwn(target, key)) return Reflect.get(target, key);
        throw new Error(`UNEXPECTED_COLLABORATOR:${String(key)}`);
      },
    },
  ) as T;
}

async function assertWireHash(response: Response, expected: string) {
  expect(response.ok).toBe(true);
  const reader = response.body!.getReader(),
    hash = createHash('sha256');
  let bytes = 0;
  for (;;) {
    const item = await reader.read();
    if (item.done) break;
    bytes += item.value.byteLength;
    hash.update(item.value);
  }
  expect(bytes).toBe(Buffer.byteLength(expected));
  expect(hash.digest('hex')).toBe(createHash('sha256').update(expected).digest('hex'));
}

async function fixture(options: { holdWriteAcknowledgement?: boolean } = {}) {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({
    type: 'sqlite',
    database: join(process.env.LILKA_DATA_DIR, `transport-${randomUUID()}.sqlite`),
    entities: [ExecutionTraceEntity, TraceEventEntity, ExecutionModelCallEntity, ResponsePartBatchEntity],
    synchronize: true,
  }).initialize();
  const logger = { info() {}, debug() {}, warn() {}, error() {} };
  const redaction = new TraceRedactionService();
  const traceArgs = [
    logger,
    db.getRepository(ExecutionTraceEntity),
    db.getRepository(TraceEventEntity),
    forbidden(),
    forbidden(),
    forbidden(),
    forbidden(),
    redaction,
    undefined,
    db,
  ] as ConstructorParameters<typeof ExecutionTraceService>;
  const traces = new ExecutionTraceService(...traceArgs);
  const journal = new ExecutionJournalService(db.getRepository(ExecutionModelCallEntity), db.getRepository(ResponsePartBatchEntity), traces, redaction, db);
  const runId = randomUUID() as UUID,
    conversationId = randomUUID() as UUID;
  const trace = await db
    .getRepository(ExecutionTraceEntity)
    .save({ generationRunId: runId, conversationId, projectId: randomUUID(), kind: 'conversation', status: 'running', schemaVersion: 2 });
  const call = await journal.startModelCall({ executionId: trace.id, idempotencyKey: 'transport' });
  const expected = Array.from({ length: 4 }, (_, index) => `${index}:` + String.fromCharCode(65 + index).repeat(19000));
  for (let index = 0; index < expected.length; index++)
    await journal.appendPartBatch({
      executionId: trace.id,
      modelCallId: call.id,
      parts: [{ partId: `p${index}`, partIndex: index, type: 'text-delta', occurredAt: new Date(), payload: { text: expected[index] } }],
    });
  // Real file SQLite projection; no memory map supplies run ownership.
  await db.query('CREATE TABLE transport_run(id TEXT PRIMARY KEY,conversationId TEXT,status TEXT)');
  await db.query('INSERT INTO transport_run VALUES(?,?,?)', [runId, conversationId, 'running']);
  const repo = Object.assign(forbidden<ConversationGenerationRunRepository>(), {
    async findMetadataById(id: UUID) {
      const rows = await db.query('SELECT id,conversationId,status FROM transport_run WHERE id=?', [id]);
      return (rows[0] ?? null) as ConversationGenerationRunEntity | null;
    },
  });
  const runRepo = { findMetadataById: repo.findMetadataById } as ConversationGenerationRunRepository;
  const args = [
    forbidden(),
    runRepo,
    forbidden(),
    forbidden(),
    logger,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    journal,
    db,
  ] as ConstructorParameters<typeof ConversationGenerationRunService>;
  const service = new ConversationGenerationRunService(...args);
  const fastify = Fastify();
  installHttpOwnership(fastify);
  const sent = gate(),
    sendRelease = gate(),
    heldStarted = gate(),
    held = gate(),
    pageDone = gate(),
    streamRelease = gate(),
    cancelStarted = gate(),
    cancelRelease = gate(),
    responseClosed = gate(),
    writeObserved = gate(),
    writeAcknowledge = gate();
  let observedResponse: import('node:http').ServerResponse | undefined;
  fastify.addHook('onRequest', async (_request, reply) => {
    observedResponse = reply.raw;
    reply.raw.once('close', responseClosed.release);
    if (options.holdWriteAcknowledgement) {
      const raw = reply.raw,
        write = raw.write;
      raw.write = function (chunk: unknown, encoding?: BufferEncoding | ((error?: Error | null) => void), callback?: (error?: Error | null) => void) {
        const cb = typeof encoding === 'function' ? encoding : callback;
        return write.call(this, chunk, typeof encoding === 'string' ? encoding : 'utf8', (error) => {
          writeObserved.release();
          void writeAcknowledge.promise.then(() => cb?.(error));
        });
      };
    }
  });
  fastify.addHook('onSend', async (_request, _reply, payload) => {
    sent.release();
    await sendRelease.promise;
    return payload;
  });
  const t = initTRPC.create({ transformer: wrapTransportTransformer(), sse: { ping: { enabled: true, intervalMs: 10 } } });
  const policy = new TransportResourceMiddleware();
  const base = t.procedure.use(async (options) => (await policy.use({ ...options, input: undefined })) as Awaited<ReturnType<typeof options.next>>);
  const observedOwners = new Set<TransportOwner>();
  const observedBase = base.use(async (options) => {
    const owner = transportOwner();
    if (owner) observedOwners.add(owner);
    return options.next();
  });
  const router = t.router({
    page: observedBase.query(async () => {
      const result = await service.readReplayPage({ conversationId, runId });
      pageDone.release();
      return result;
    }),
    held: observedBase.query(async () => {
      heldStarted.release();
      await held.promise;
      return 'HELD';
    }),
    // Regression: ordinary existing large API output is not subjected to replay preflight policy.
    unsafeResult: observedBase.query(() => {
      const value = {};
      Object.defineProperty(value, 'body', {
        enumerable: true,
        get() {
          throw Error('ACCESSOR_MUST_NOT_RUN');
        },
      });
      return value;
    }),
    undefinedResult: observedBase.query(() => undefined),
    expectedError: observedBase.query(() => {
      throw Error('EXPECTED_QUERY_ERROR');
    }),
    projectSnapshot: observedBase.query(() => ({ version: 5, skills: [{ name: 'large-legitimate-skill', content: 'P'.repeat(45 * 1024 * 1024) }] })),
    largeHistory: observedBase.query(() => 'H'.repeat(4 * 1024 * 1024)),
    stream: observedBase.subscription(async function* () {
      try {
        yield { text: 'SSE_CANONICAL_FIRST' };
        await streamRelease.promise;
        yield { text: 'SSE_CANONICAL_FINAL' };
      } finally {
        cancelStarted.release();
        await cancelRelease.promise;
      }
    }),
    streamError: observedBase.subscription(async function* () {
      yield { text: 'BEFORE_STREAM_ERROR' };
      throw new Error('EXPECTED_FIXTURE_STREAM_ERROR');
    }),
  });
  await fastify.register(fastifyTRPCPlugin, { prefix: '/trpc', trpcOptions: { router } });
  const address = await fastify.listen({ host: '127.0.0.1', port: 0 });
  return {
    db,
    fastify,
    service,
    expected,
    address,
    sent,
    sendRelease,
    heldStarted,
    held,
    pageDone,
    streamRelease,
    cancelStarted,
    cancelRelease,
    responseClosed,
    writeObserved,
    writeAcknowledge,
    awaitOwners: () => Promise.all([...observedOwners].map((owner) => owner.settled)),
    async close() {
      held.release();
      sendRelease.release();
      streamRelease.release();
      cancelRelease.release();
      writeAcknowledge.release();
      await fastify.close();
      await Promise.all([...observedOwners].map((owner) => owner.settled));
      service.onModuleDestroy();
      await db.destroy();
    },
  };
}

for (const mode of ['single', 'batch', 'jsonl'] as const)
  test(`actual transport retains canonical replay through ${mode} serialization/send`, async () => {
    const before = desktopStreamBudget.snapshot().usedBytes;
    const f = await fixture();
    try {
      const suffix = mode === 'single' ? 'page' : 'page,held?batch=1';
      const request = fetch(`${f.address}/trpc/${suffix}`, { headers: mode === 'jsonl' ? { 'trpc-accept': 'application/jsonl' } : {} });
      await f.pageDone.promise;
      // Batch Promise.all or JSONL producer has actual page DTO; response not released.
      expect(replayStreamBudget.snapshot().usedBytes).toBeGreaterThan(0);
      if (mode !== 'single') f.held.release();
      await f.sent.promise;
      expect(replayStreamBudget.snapshot().usedBytes).toBeGreaterThan(0);
      f.sendRelease.release();
      const response = await request;
      const body = await response.text();
      if (mode === 'jsonl') {
        expect(response.headers.get('content-type')).toContain('application/json');
        const lines = body.trim().split('\n');
        expect(lines.length).toBeGreaterThan(1);
        expect(JSON.parse(lines[0])).toHaveProperty('0');
        for (const line of lines) expect(() => JSON.parse(line)).not.toThrow();
      }
      for (const text of f.expected) expect(body.includes(text)).toBe(true);
    } finally {
      await f.close();
    }
    expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
  });

test('JSONL disconnect retains credit while actual RPC/SQL work is held, then releases after real settlement', async () => {
  const before = desktopStreamBudget.snapshot().usedBytes;
  const f = await fixture(),
    abort = new AbortController();
  try {
    const request = fetch(`${f.address}/trpc/page,held?batch=1`, { headers: { 'trpc-accept': 'application/jsonl' }, signal: abort.signal }).catch(
      (error) => error,
    );

    await Promise.all([f.pageDone.promise, f.heldStarted.promise, f.sent.promise]);

    f.sendRelease.release();
    abort.abort();
    await request;
    expect(transportSnapshot().owners).toBeGreaterThan(0);
    expect(replayStreamBudget.snapshot().usedBytes).toBeGreaterThan(0);
    f.held.release();
  } finally {
    await f.close();
  }
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
});

test('normal 4MiB history API preserves full output', async () => {
  const f = await fixture();
  try {
    f.sendRelease.release();
    const response = await fetch(`${f.address}/trpc/largeHistory`);
    await assertWireHash(response, JSON.stringify({ result: { data: 'H'.repeat(4 * 1024 * 1024) } }));
  } finally {
    await f.close();
  }
});

async function readUntil(reader: ReadableStreamDefaultReader<Uint8Array>, marker: string): Promise<string> {
  const decoder = new TextDecoder();
  let text = '';
  while (!text.includes(marker)) {
    const part = await reader.read();
    if (part.done) throw Error(`MISSING_WIRE_MARKER:${marker}`);
    text += decoder.decode(part.value, { stream: true });
    if (text.length > 1024 * 1024) throw Error('TEST_WIRE_BOUND');
  }
  return text;
}

test('actual SSE heartbeat and source frames are charged until write ack; cancellation awaits real iterator finalizer', async () => {
  const baseline = desktopStreamBudget.snapshot().usedBytes;
  const f = await fixture(),
    abort = new AbortController();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    f.sendRelease.release();
    const response = await fetch(`${f.address}/trpc/stream`, { headers: { accept: 'text/event-stream' }, signal: abort.signal });
    reader = response.body!.getReader();
    const first = await readUntil(reader, 'SSE_CANONICAL_FIRST');
    expect(first).toContain('event: connected');
    await readUntil(reader, 'event: ping');
    abort.abort();
    // Real underlying generator is still blocked in next(), then in finally.
    expect(transportSnapshot().owners).toBeGreaterThan(0);
    f.streamRelease.release();
    await f.cancelStarted.promise;
    expect(transportSnapshot().owners).toBeGreaterThan(0);
    f.cancelRelease.release();
    await reader.cancel().catch(() => undefined);
  } finally {
    f.streamRelease.release();
    f.cancelRelease.release();
    await f.close();
  }
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
});

test('actual SSE serialized-error uses charged frame, preserves prefix once and releases after stream finishes', async () => {
  const baseline = desktopStreamBudget.snapshot().usedBytes;
  const f = await fixture();
  try {
    f.sendRelease.release();
    const response = await fetch(`${f.address}/trpc/streamError`, { headers: { accept: 'text/event-stream' } });
    const text = await response.text();
    expect(text.split('BEFORE_STREAM_ERROR')).toHaveLength(2);
    expect(text).toContain('event: serialized-error');
  } finally {
    await f.close();
  }
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
});

test('actual SQLite result callback held before decode retains page credit through disconnect; no DTO escapes after closed transport', async () => {
  const baseline = desktopStreamBudget.snapshot().usedBytes;
  const f = await fixture(),
    abort = new AbortController(),
    sqlHeld = gate(),
    sqlRelease = gate();
  const connection = (f.db.driver as SqliteDriver).databaseConnection as Database;
  const original = connection.all;
  let observedRows = 0;
  connection.all = function (sql: string, ...parameters: unknown[]) {
    const callback = parameters.at(-1);
    if (typeof callback !== 'function' || !sql.includes('response_part_batch_entity') || !sql.includes('bounded_body'))
      return Reflect.apply(original, this, [sql, ...parameters]);
    const actualCallback = callback as (this: unknown, error: Error | null, rows: unknown[]) => void;
    const delayed = function (this: unknown, error: Error | null, rows: unknown[]) {
      observedRows = rows.length;
      sqlHeld.release();
      void sqlRelease.promise.then(() => actualCallback.call(this, error, rows));
    };
    return Reflect.apply(original, this, [sql, ...parameters.slice(0, -1), delayed]);
  };
  try {
    f.sendRelease.release();
    const request = fetch(`${f.address}/trpc/page`, { signal: abort.signal }).catch((error) => error);
    await sqlHeld.promise;
    expect(observedRows).toBeGreaterThan(0);
    expect(replayStreamBudget.snapshot().usedBytes).toBeGreaterThanOrEqual(526336);
    abort.abort();
    await request;
    await f.responseClosed.promise;
    expect(replayStreamBudget.snapshot().usedBytes).toBeGreaterThanOrEqual(526336);
    expect(transportSnapshot().owners).toBeGreaterThan(0);
    sqlRelease.release();
  } finally {
    sqlRelease.release();
    connection.all = original;
    await f.close();
  }
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
});

test('native HTTP queue disposal is distinct from ack; late callback is idempotent and never frees unsettled source finalizer', async () => {
  const { transportOwnerUsage } = await import('@/server/shared/helpers/http/transport-budget-state');
  const baseline = desktopStreamBudget.snapshot().usedBytes,
    before = transportOwnerUsage();
  const f = await fixture({ holdWriteAcknowledgement: true }),
    abort = new AbortController();
  try {
    f.sendRelease.release();
    const response = await fetch(`${f.address}/trpc/stream`, { headers: { accept: 'text/event-stream' }, signal: abort.signal });
    const reader = response.body!.getReader();
    await readUntil(reader, 'SSE_CANONICAL_FIRST');
    await f.writeObserved.promise;
    abort.abort();
    await f.responseClosed.promise;
    f.streamRelease.release();
    await f.cancelStarted.promise;
    expect(transportSnapshot().owners).toBeGreaterThan(0);
    f.cancelRelease.release();
    await f.awaitOwners();
    expect(transportOwnerUsage().disposedWrites).toBeGreaterThan(before.disposedWrites);
    const afterDisposed = transportOwnerUsage();
    f.writeAcknowledge.release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(transportOwnerUsage().acknowledgedWrites).toBe(afterDisposed.acknowledgedWrites);
    expect(transportOwnerUsage().disposedWrites).toBe(afterDisposed.disposedWrites);
    await reader.cancel().catch(() => undefined);
  } finally {
    await f.close();
  }
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(baseline);
});

test('installed JSONL adapter initial head, undefined and query error frames are owned and settle', async () => {
  const before = desktopStreamBudget.snapshot().usedBytes,
    f = await fixture();
  try {
    f.sendRelease.release();
    const response = await fetch(`${f.address}/trpc/undefinedResult,expectedError?batch=1`, { headers: { 'trpc-accept': 'application/jsonl' } });
    const body = await response.text(),
      lines = body.trim().split('\n');
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(lines.length).toBeGreaterThan(1);
    expect(JSON.parse(lines[0])).toHaveProperty('0');
    for (const line of lines) expect(() => JSON.parse(line)).not.toThrow();
    expect(body).toContain('EXPECTED_QUERY_ERROR');
  } finally {
    await f.close();
  }
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
});

test('actual serialization preflight rejects accessor before execution and releases response ownership', async () => {
  const before = desktopStreamBudget.snapshot().usedBytes,
    f = await fixture();
  try {
    f.sendRelease.release();
    const response = await fetch(`${f.address}/trpc/unsafeResult?batch=1`);
    const body = await response.text();
    expect(response.ok).toBe(false);
    expect(body).not.toContain('ACCESSOR_MUST_NOT_RUN');
    expect(body).toContain('error');
  } finally {
    await f.close();
  }
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
});

test('isolated existing V5 snapshot preserves legitimate 45MiB skill payload without replay policy cap', async () => {
  const before = desktopStreamBudget.snapshot().usedBytes,
    f = await fixture();
  try {
    f.sendRelease.release();
    const response = await fetch(`${f.address}/trpc/projectSnapshot`);
    await assertWireHash(
      response,
      JSON.stringify({ result: { data: { version: 5, skills: [{ name: 'large-legitimate-skill', content: 'P'.repeat(45 * 1024 * 1024) }] } } }),
    );
  } finally {
    await f.close();
  }
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
});

test('mixed replay batch rejects oversized unrelated result explicitly and preserves replay without dispatch', async () => {
  const before = desktopStreamBudget.snapshot().usedBytes,
    f = await fixture();
  try {
    f.sendRelease.release();
    const response = await fetch(`${f.address}/trpc/page,projectSnapshot?batch=1`);
    const body = await response.json();
    expect(body[0].result.data.events).toBeDefined();
    expect(body[1].error).toBeDefined();
    expect(body[1].error.message).toBe('Transport encoding capacity exceeded');
    expect(await f.db.getRepository(ExecutionModelCallEntity).count()).toBe(1);
  } finally {
    await f.close();
  }
  expect(desktopStreamBudget.snapshot().usedBytes).toBe(before);
});
