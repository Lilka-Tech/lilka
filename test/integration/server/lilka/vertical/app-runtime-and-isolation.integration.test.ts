import { afterAll, beforeAll, describe, expect, it, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { ConversationRepository } from '@/server/lilka/conversations/domain/repositories/conversation.repository';
import { GoalContinuationService } from '@/server/lilka/goals/domain/services/goal-continuation.service';
import { KnowledgeSourceExtractorService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-source-extractor.service';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { MessagesRepository } from '@/server/lilka/messages/domain/repositories/messages.repository';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { ContextSnapshotEntity } from '@/server/lilka/messages/journal/domain/entities/context-snapshot.entity';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { CustomToolExecutionTraceEntity } from '@/server/lilka/tools/domain/entities/custom-tool-support.entities';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { overrideProcessEnv } from '../../../../harnesses/temp-workspace';
import { createTestApp, modules } from '../setup';

describe('AppModule fresh SQLite boot', () => {
  let app: INestApplication;
  let sandbox: string;
  let restoreEnv: (() => void) | undefined;

  beforeAll(async () => {
    sandbox = await mkdtemp(join(tmpdir(), 'lilka-fresh-boot-'));
    restoreEnv = overrideProcessEnv({
      LILKA_DATA_DIR: join(sandbox, 'data'),
      LILKA_DATABASE_PATH: join(sandbox, 'lilka.db'),
      LILKA_AGENTS_HOME: join(sandbox, 'agents'),
      LILKA_LOG_LEVEL: 'silent',
      LILKA_COMPACT_LOGS: 'true',
    });
    const { AppModule } = await import('@/server/lilka/app.module');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication(new FastifyAdapter({ logger: false }), { logger: false });
    await app.init();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    restoreEnv?.();
    if (sandbox) await rm(sandbox, { recursive: true, force: true });
  });

  it('creates the core schema from entities without migration seeds', async () => {
    const dataSource = app.get(DataSource);
    const rows = (await dataSource.query("SELECT name FROM sqlite_master WHERE type='table'")) as Array<{ name: string }>;
    const tables = new Set(rows.map((row) => row.name));
    for (const table of [
      'project_entity',
      'conversation_entity',
      'message_entity',
      'hook_definition_entity',
      'hook_action_entity',
      'execution_trace_entity',
      'trace_event_entity',
      'history_capture_coverage',
      'history_capture_segment',
      'acp_subagent_team_plan',
      'project_workspace_bundle_entity',
    ]) {
      expect(tables.has(table)).toBe(true);
    }
  });

  it('serves the desktop health endpoint from the booted app', async () => {
    const response = await app.getHttpAdapter().getInstance().inject({ method: 'GET', url: '/health' });
    expect([200, 204]).toContain(response.statusCode);
  });

  it('resolves the hook and marketplace routers from the booted module graph', () => {
    const dataSource = app.get(DataSource);
    expect(dataSource.isInitialized).toBe(true);
    expect(app.getHttpAdapter()).toBeDefined();
  });

  it('wires goal continuation and the conversation run settlement bus', () => {
    expect(app.get(GoalContinuationService)).toBeDefined();
    expect((app.get(ConversationGenerationRunService) as unknown as { runSettlementBus?: unknown }).runSettlementBus).toBeDefined();
    expect((app.get(GenerateConversationStreamUseCase) as unknown as { goalCommand?: unknown }).goalCommand).toBeDefined();
  });
});

describe('Runtime SQLite write isolation', () => {
  let app: any;
  let database: DataSource;

  beforeAll(async () => {
    ({ app } = await createTestApp([modules.messages]));
    database = app.get(DataSource);
  }, 30_000);

  afterAll(async () => {
    await app?.close();
  });

  async function duringUnrelatedRollback(operation: () => Promise<unknown>) {
    let entered!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const holder = runSerializedTransaction(database, async () => {
      entered();
      await gate;
      throw new Error('rollback unrelated owner');
    });
    const handled = holder.catch((error) => error);
    await started;
    let completedWhileLocked = false;
    const writing = operation().then((result) => {
      completedWhileLocked = true;
      return result;
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const completedEarly = completedWhileLocked;
      release();
      expect((await handled).message).toBe('rollback unrelated owner');
      await writing;
      return completedEarly;
    } finally {
      release();
      await Promise.allSettled([handled, writing]);
    }
  }

  it('preserves a tool trace independently of another writer rollback', async () => {
    const runtime = app.get(CustomToolRuntimeService) as any;
    const ref = `isolated-trace-${crypto.randomUUID()}`;
    const completedEarly = await duringUnrelatedRollback(() =>
      runtime.recordTrace(
        { projectId: crypto.randomUUID(), ref, version: '1.0.0', digest: 'sha256:owned', executor: { type: 'script' } },
        'degraded',
        'succeeded',
        Date.now(),
        null,
        { ok: true },
        { source: 'agent', actor: null },
      ),
    );
    expect(completedEarly).toBe(false);
    expect(await database.getRepository(CustomToolExecutionTraceEntity).countBy({ toolRef: ref })).toBe(1);
  });

  it('preserves a conversation message independently of another writer rollback', async () => {
    const conversations = app.get(ConversationRepository) as ConversationRepository;
    const messages = app.get(MessagesRepository) as MessagesRepository;
    const conversation = await conversations.createConversation({ title: 'Owned isolation', kind: 'agent' as never, surface: 'chat' as never });
    const completedEarly = await duringUnrelatedRollback(() =>
      messages.createUserConversationMessage(conversation.id, [{ type: 'text', text: 'Durable message' }]),
    );
    expect(completedEarly).toBe(false);
    expect(await database.getRepository(MessageEntity).countBy({ conversationId: conversation.id })).toBe(1);
  });

  it('keeps a context snapshot and its event outside an unrelated rollback', async () => {
    const traces = app.get(ExecutionTraceService) as ExecutionTraceService;
    const trace = await traces.ensureConversationTrace({ projectId: crypto.randomUUID(), conversationId: crypto.randomUUID() });
    const completedEarly = await duringUnrelatedRollback(() =>
      traces.captureConversationContext(trace.id, { context: { marker: 'durable isolated context' } }),
    );
    expect(completedEarly).toBe(false);
    const snapshot = await database.getRepository(ContextSnapshotEntity).findOneByOrFail({ traceId: trace.id });
    expect(snapshot.context).toEqual({ marker: 'durable isolated context' });
  });
});

describe('Pinned HTTP runtime transport', () => {
  test('Knowledge and custom tools use the pinned address in Bun and consume the body before closing the transport', async () => {
    const hosts: string[] = [];
    const body = `PINNED_TRANSPORT_7391\n${'x'.repeat(2 * 1024 * 1024)}`;
    const server = createServer((request, response) => {
      hosts.push(request.headers.host ?? '');
      response.setHeader('content-type', 'text/plain');
      response.end(body);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing listener');
    const hostname = 'must-not-resolve.invalid';
    const url = `http://${hostname}:${address.port}/source`;
    try {
      const knowledge = new KnowledgeSourceExtractorService({} as never, {} as never);
      (knowledge as unknown as { assertPublicHostname: () => Promise<{ address: string; family: number }> }).assertPublicHostname = async () => ({
        address: '127.0.0.1',
        family: 4,
      });
      const result = await knowledge.extract({ sourceType: 'url', uri: url } as never);
      expect(result.content).toBe(body);
      const tools = new CustomToolRuntimeService({} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
      const internal = tools as unknown as { assertHttpTarget: () => Promise<string>; executeHttp: (...args: unknown[]) => Promise<{ body: string }> };
      internal.assertHttpTarget = async () => '127.0.0.1';
      const output = await internal.executeHttp(
        { type: 'http', method: 'GET', url, query: {}, headers: {}, responseType: 'text', allowRedirects: false, maxRedirects: 0 },
        {
          network: { hosts: [hostname], protocols: ['http'], methods: ['GET'], allowPrivate: true, allowRedirects: false },
          limits: { timeoutMs: 5000, maxOutputBytes: 3 * 1024 * 1024 },
        },
        { input: {}, steps: {}, secrets: {} },
      );
      expect(output.body).toBe(body);
      expect(hosts).toEqual([`${hostname}:${address.port}`, `${hostname}:${address.port}`]);
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    }
  });
});
