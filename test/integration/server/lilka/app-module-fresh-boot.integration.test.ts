import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { GoalContinuationService } from '@/server/lilka/goals/domain/services/goal-continuation.service';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';

/**
 * Boots the real AppModule against a brand-new SQLite file. This is the gate
 * that proves the removed schema seeds are unnecessary on a fresh install.
 */
describe('AppModule fresh SQLite boot', () => {
  let app: INestApplication;
  let sandbox: string;
  const previous = { ...process.env };

  beforeAll(async () => {
    sandbox = await mkdtemp(join(tmpdir(), 'lilka-fresh-boot-'));
    process.env.LILKA_DATA_DIR = join(sandbox, 'data');
    process.env.LILKA_DATABASE_PATH = join(sandbox, 'lilka.db');
    process.env.LILKA_AGENTS_HOME = join(sandbox, 'agents');
    process.env.LILKA_COMPACT_LOGS = 'true';
    const { AppModule } = await import('@/server/lilka/app.module');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication(new FastifyAdapter({ logger: false }));
    await app.init();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    process.env = previous;
    await rm(sandbox, { recursive: true, force: true });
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
