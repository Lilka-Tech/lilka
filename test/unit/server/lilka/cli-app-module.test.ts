import 'reflect-metadata';
import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppRouterHost } from 'nestjs-trpc';
import { DataSource } from 'typeorm';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { CliAppModule } from '@/server/lilka/cli-app.module';
import { DesktopHealthController } from '@/server/lilka/desktop-health.controller';
import { ChatAttachmentController } from '@/server/lilka/filesystem/inbound/controllers/chat-attachment.controller';
import { WorkspaceAssetController } from '@/server/lilka/filesystem/inbound/controllers/workspace-asset.controller';
import { HarnessHistoryFileController } from '@/server/lilka/harness/inbound/controllers/harness-history-file.controller';
import { KnowledgeUploadController } from '@/server/lilka/knowledge-labs/inbound/controllers/knowledge-upload.controller';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { RecordingFileServer } from '@/server/lilka/recordings/inbound/controllers/recording-upload.controller';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { AudioPromptController } from '@/server/lilka/tools/inbound/controllers/audio-prompt.controller';

const noopLogger = {
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {},
};

const envKeys = ['LILKA_DATA_DIR', 'LILKA_DATABASE_PATH', 'LILKA_DISABLE_BACKGROUND_MODEL_SYNC', 'LILKA_LOG_LEVEL'] as const;

describe('HTTP-only controllers headless decoupling', () => {
  it.each([
    { label: 'undefined HttpAdapterHost', adapterHost: undefined },
    { label: 'HttpAdapterHost with undefined httpAdapter', adapterHost: { httpAdapter: undefined } },
    { label: 'HttpAdapterHost with null httpAdapter (Nest application context)', adapterHost: { httpAdapter: null } },
  ])('instantiates and runs onModuleInit() cleanly across all 6 controllers with $label', async ({ adapterHost }) => {
    const host = adapterHost as never;

    const recording = new RecordingFileServer(host, {} as never, {} as never);
    expect(() => recording.onModuleInit()).not.toThrow();

    const knowledge = new KnowledgeUploadController(host, {} as never, {} as never, {} as never);
    expect(() => knowledge.onModuleInit()).not.toThrow();

    const chatAttachment = new ChatAttachmentController(host);
    expect(() => chatAttachment.onModuleInit()).not.toThrow();

    const workspaceAsset = new WorkspaceAssetController(noopLogger as never, host, {} as never);
    expect(() => workspaceAsset.onModuleInit()).not.toThrow();

    const audioPrompt = new AudioPromptController(host, {} as never);
    await expect(audioPrompt.onModuleInit()).resolves.toBeUndefined();

    const harnessHistory = new HarnessHistoryFileController(host, {} as never, {} as never);
    expect(() => harnessHistory.onModuleInit()).not.toThrow();
  });
});

describe('CliAppModule headless Nest application context', () => {
  const tempDirs: string[] = [];
  const savedEnv = new Map<string, string | undefined>();
  let ctx: INestApplicationContext | undefined;

  afterEach(async () => {
    if (ctx) {
      await ctx.close();
      ctx = undefined;
    }
    for (const [key, value] of savedEnv.entries()) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    savedEnv.clear();
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('boots cleanly without HTTP or tRPC, resolves core domain services, and closes cleanly', async () => {
    const tempDir = mkdtempSync(path.join(tmpdir(), 'lilka-cli-app-module-'));
    tempDirs.push(tempDir);
    const dataDir = path.join(tempDir, 'data');
    const databasePath = path.join(dataDir, 'cli-test.db');

    for (const key of envKeys) {
      savedEnv.set(key, process.env[key]);
    }
    process.env.LILKA_DATA_DIR = dataDir;
    process.env.LILKA_DATABASE_PATH = databasePath;
    process.env.LILKA_DISABLE_BACKGROUND_MODEL_SYNC = 'true';
    process.env.LILKA_LOG_LEVEL = 'silent';

    ctx = await NestFactory.createApplicationContext(CliAppModule, { logger: false });

    const dataSource = ctx.get(DataSource);
    expect(dataSource.isInitialized).toBe(true);
    expect(dataSource.options.database).toBe(path.resolve(databasePath));

    expect(ctx.get(ConversationGenerationRunService)).toBeInstanceOf(ConversationGenerationRunService);
    expect(ctx.get(ExecuteTaskUseCase)).toBeInstanceOf(ExecuteTaskUseCase);
    expect(ctx.get(ExecutionTraceService)).toBeInstanceOf(ExecutionTraceService);
    expect(ctx.get(CreateProjectUseCase)).toBeInstanceOf(CreateProjectUseCase);
    expect(ctx.get(CreateAgentUseCase)).toBeInstanceOf(CreateAgentUseCase);

    expect(() => ctx?.get(AppRouterHost)).toThrow();
    expect(() => ctx?.get(DesktopHealthController)).toThrow();

    await ctx.close();
    ctx = undefined;
    expect(dataSource.isInitialized).toBe(false);
  }, 60_000);
});
