/** Private fixture: actual engine SQLITE_FULL, same initialized file DataSource/handle. */
import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { findLocalResourceError } from '@/server/shared/helpers/local-resource-error';

test('same-connection SQLite engine FULL is fatal; committed prefix and transaction state remain valid', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const db = await new DataSource({
    type: 'sqlite',
    database: join(process.env.LILKA_DATA_DIR, `engine-full-${randomUUID()}.sqlite`),
    entities: [],
  }).initialize();
  try {
    await db.query('CREATE TABLE proof(id TEXT PRIMARY KEY,body TEXT)');
    await db.query('INSERT INTO proof VALUES(?,?)', ['confirmed', 'CONFIRMED_PREFIX']);
    const [{ page_count: pages }] = await db.query('PRAGMA page_count');
    const [{ max_page_count: cap }] = await db.query(`PRAGMA max_page_count=${Number(pages)}`);
    expect(cap).toBe(pages);
    let failure: unknown;
    try {
      await db.query('INSERT INTO proof VALUES(?,?)', ['unconfirmed', randomUUID().repeat(65536)]);
    } catch (error) {
      failure = error;
    }
    const typed = failure && typeof failure === 'object' ? (failure as { code?: string; driverError?: { code?: string }; message?: string }) : {};
    expect(typed.code ?? typed.driverError?.code).toBe('SQLITE_FULL');
    const fatal = findLocalResourceError(failure);
    expect(fatal).toBeInstanceOf(Error);
    expect(await db.query('SELECT id,body FROM proof')).toEqual([{ id: 'confirmed', body: 'CONFIRMED_PREFIX' }]);
    expect(await db.query('PRAGMA integrity_check')).toEqual([{ integrity_check: 'ok' }]);
  } finally {
    await db.destroy();
  }
});

test('typed wrappers preserve CONTEXT_SOURCE_CAPACITY and extended engine IOERR as fatal while ordinary provider failure is recoverable', () => {
  for (const code of ['CONTEXT_SOURCE_CAPACITY', 'SQLITE_FULL', 'SQLITE_IOERR', 'SQLITE_IOERR_WRITE', 'SQLITE_IOERR_FSYNC']) {
    const original = Object.assign(new Error('opaque'), { code });
    expect(findLocalResourceError({ cause: { originalError: original } })).toBe(original);
  }
  expect(findLocalResourceError(new Error('provider temporarily unavailable'))).toBeUndefined();
  // This is a CLASSIFIER unit fixture, not proof of genuine filesystem IOERR.
});

test('actual SDK stops after one strict HTTP dispatch when same-connection SQLite engine FULL occurs in a real tool', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID || !process.env.LILKA_DATA_DIR) throw Error('H01_REQUIRED');
  const { jsonSchema, tool } = await import('ai');
  const { AiStreamMapper } = await import('@/server/lilka/messages/outbound/mappers/ai-stream.mapper');
  const { CustomOpenAiCompatibleProviderFactory } = await import('@/server/shared/modules/ai/custom-openai.port');
  const { startModelFixture } = await import('../../fixtures/model-http');
  const db = await new DataSource({
    type: 'sqlite',
    database: join(process.env.LILKA_DATA_DIR, `sdk-engine-full-${randomUUID()}.sqlite`),
    entities: [],
  }).initialize();
  const fixture = await startModelFixture({
    scenario: {
      id: 'actual-sdk-engine-full',
      turns: [
        {
          id: 'one-inference',
          expect: { model: 'engine-full-model', lastUserMessage: 'ENGINE_FULL_TASK', stream: true },
          chunks: [{ toolCall: { index: 0, id: 'engine-full-call', name: 'write_actual_sqlite', arguments: '{}' } }],
          finishReason: 'tool_calls',
        },
      ],
    },
  });
  try {
    await db.query('CREATE TABLE proof(id TEXT PRIMARY KEY,body TEXT)');
    await db.query('INSERT INTO proof VALUES(?,?)', ['confirmed', 'SDK_CONFIRMED_PREFIX']);
    const [{ page_count: pages }] = await db.query('PRAGMA page_count');
    await db.query(`PRAGMA max_page_count=${Number(pages)}`);
    const logger = { info() {}, debug() {}, warn() {}, error() {} } as ConstructorParameters<typeof AiStreamMapper>[0];
    const mapper = new AiStreamMapper(logger);
    const model = await new CustomOpenAiCompatibleProviderFactory().create({
      modelName: 'engine-full-model',
      providerName: 'fixture-only',
      baseUrl: fixture.baseUrl,
      apiKey: 'fixture-only',
      authFields: [],
    });
    let engineFailure: unknown;
    const result = await mapper.buildStreamResult({
      model,
      settings: { maxRetries: 2 },
      messages: [{ role: 'user', content: 'ENGINE_FULL_TASK' }],
      maxToolSteps: 8,
      tools: {
        write_actual_sqlite: tool({
          inputSchema: jsonSchema({ type: 'object', properties: {} }),
          execute: async () => {
            try {
              await db.query('INSERT INTO proof VALUES(?,?)', ['unconfirmed', randomUUID().repeat(16384)]);
            } catch (error) {
              engineFailure = error;
              throw error;
            }
            throw Error('ENGINE_FULL_NOT_ENFORCED');
          },
        }),
      },
    });
    let observed: unknown;
    try {
      for await (const part of result.fullStream) if (part.type === 'error') observed = part.error;
    } catch (error) {
      observed = error;
    }
    const engine = engineFailure && typeof engineFailure === 'object' ? (engineFailure as { code?: string; driverError?: { code?: string } }) : {};
    expect(engine.code ?? engine.driverError?.code).toBe('SQLITE_FULL');
    expect(findLocalResourceError(observed)).toBe(engineFailure);
    expect(await db.query('SELECT id,body FROM proof')).toEqual([{ id: 'confirmed', body: 'SDK_CONFIRMED_PREFIX' }]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fixture.events.filter((event) => event.type === 'accepted')).toHaveLength(1);
    expect(fixture.events.some((event) => event.type === 'unexpected')).toBe(false);
    fixture.assertComplete();
  } finally {
    await fixture.close();
    await db.destroy();
  }
}, 10000);
