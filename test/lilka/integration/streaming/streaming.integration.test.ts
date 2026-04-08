import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import type { INestApplication } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { getRepositoryToken } from '@nestjs/typeorm';
import { modules } from '../setup';
import { AiContract } from '@/server/modules/lilka/messages/domain/contracts/ai.contract';
import { MessageService } from '@/server/modules/lilka/messages/domain/services/message.service';
import { ProviderEntity } from '@/server/modules/lilka/providers/domain/entities/provider.entity';
import { ModelEntity } from '@/server/modules/lilka/models/domain/entities/model.entity';
import { AgentEntity } from '@/server/modules/lilka/agents/domain/entities/agent.entity';
import { MessageEntity } from '@/server/modules/lilka/messages/domain/entities/message.entity';
import { TaskEntity } from '@/server/modules/lilka/tasks/domain/entities/task.entity';
import { collectGeneratorResult } from '../../utils/collect-generator-result';

// ---------------------------------------------------------------------------
// Mock AI adapter that yields predetermined stream chunks
// ---------------------------------------------------------------------------
class MockAiAdapter extends AiContract {
  async *generateStream(_data: {
    agent: AgentEntity;
    settings: any;
    message: any[];
    model: ModelEntity;
  }) {
    yield { type: 'text-delta', textDelta: 'Hello' } as any;
    yield { type: 'text-delta', textDelta: ' World' } as any;
    yield { type: 'text-delta', textDelta: '!' } as any;
    return 'Hello World!';
  }
}

// A variant that errors mid-stream
class ErrorMidStreamAiAdapter extends AiContract {
  async *generateStream(_data: {
    agent: AgentEntity;
    settings: any;
    message: any[];
    model: ModelEntity;
  }): AsyncGenerator<any, string, unknown> {
    yield { type: 'text-delta', textDelta: 'partial' } as any;
    throw new Error('LLM connection lost');
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
async function seedProviderAndModel(app: INestApplication): Promise<ModelEntity> {
  const providerRepo = app.get<Repository<ProviderEntity>>(
    getRepositoryToken(ProviderEntity),
  );
  const modelRepo = app.get<Repository<ModelEntity>>(
    getRepositoryToken(ModelEntity),
  );

  const provider = await providerRepo.save(
    providerRepo.create({
      name: 'test-provider',
      baseUrl: 'http://localhost:11434',
      apiKey: 'test-key',
    }),
  );

  return modelRepo.save(
    modelRepo.create({
      name: 'test-model',
      provider,
      supportsTools: true,
      supportsStreaming: true,
    }),
  );
}

async function seedAgent(
  app: INestApplication,
  model: ModelEntity,
  name = 'TestAgent',
): Promise<AgentEntity> {
  const agentRepo = app.get<Repository<AgentEntity>>(
    getRepositoryToken(AgentEntity),
  );

  return agentRepo.save(
    agentRepo.create({
      name,
      description: 'Agent for integration tests',
      systemPrompt: 'You are a test assistant.',
      model,
    }),
  );
}

async function seedTask(
  app: INestApplication,
  input = 'test input',
): Promise<TaskEntity> {
  const taskRepo = app.get<Repository<TaskEntity>>(
    getRepositoryToken(TaskEntity),
  );
  return taskRepo.save(
    taskRepo.create({
      type: 'raw',
      input,
    }),
  );
}

// ---------------------------------------------------------------------------
// Custom app builder that injects the mock AI adapter
// ---------------------------------------------------------------------------
async function createTestAppWithMockAi(MockClass: typeof AiContract = MockAiAdapter) {
  // We re-use createTestApp but need to override AiContract.
  // Since createTestApp already builds, we replicate the pattern with override.
  const path = require('node:path');
  const { EventEmitterModule } = require('@nestjs/event-emitter');
  const { TypeOrmModule } = require('@nestjs/typeorm');
  const { LoggerModule } = require('nestjs-pino');
  const { HelpersModule } = require('@/server/shared/common/helpers/helpers.module');
  const { WorkspaceToolsProvider } = require('@/server/modules/lilka/tools/outbound/ports/tools/workspace-tools.provider');
  const { WorkspaceToolsPermissionsSeed } = require('@/server/modules/lilka/tools/outbound/seed/workspace-tools-permissions.seed');
  const { ProvidersSeed } = require('@/server/modules/lilka/providers/outbound/seed/provider.seed');
  const { ModelPreferenceSeed } = require('@/server/modules/lilka/user-settings/outbound/seed/model-preference.seed');
  const { ToolsSeed } = require('@/server/modules/lilka/tools/outbound/seed/tool.seed');
  const { Injectable } = require('@nestjs/common');
  const { Test } = require('@nestjs/testing');

  @Injectable()
  class NoOpSeed {
    async onApplicationBootstrap() {}
  }

  const entitiesPath = path.join(__dirname, '../../../src/**/*.entity{.ts,.js}');

  const allModules = [
    modules.agencies,
    modules.steps,
    modules.providers,
    modules.models,
    modules.agents,
    modules.tools,
    modules['user-settings'],
    modules.tasks,
    modules.skills,
    modules.commands,
  ];

  const builder = Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({
        type: 'sqlite',
        database: ':memory:',
        entities: [entitiesPath],
        synchronize: true,
        autoLoadEntities: true,
      }),
      EventEmitterModule.forRoot(),
      HelpersModule,
      LoggerModule.forRoot({
        pinoHttp: {
          transport: { target: 'pino-pretty', options: { singleLine: true } },
        },
      }),
      ...allModules,
    ],
  });

  builder.overrideProvider(AiContract).useClass(MockClass);

  try { builder.overrideProvider(ProvidersSeed).useClass(NoOpSeed); } catch {}
  try { builder.overrideProvider(ModelPreferenceSeed).useClass(NoOpSeed); } catch {}
  try { builder.overrideProvider(ToolsSeed).useClass(NoOpSeed); } catch {}
  try { builder.overrideProvider(WorkspaceToolsProvider).useClass(NoOpSeed); } catch {}
  try { builder.overrideProvider(WorkspaceToolsPermissionsSeed).useClass(NoOpSeed); } catch {}

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  return { app, moduleRef };
}

// ===========================================================================
// 1. Agent Message Streaming
// ===========================================================================
describe('Streaming integration — Agent message streaming', () => {
  let app: INestApplication;
  let messageService: MessageService;
  let model: ModelEntity;
  let agent: AgentEntity;

  beforeAll(async () => {
    ({ app } = await createTestAppWithMockAi());
    messageService = app.get(MessageService);
    model = await seedProviderAndModel(app);
    agent = await seedAgent(app, model);
  });

  afterAll(async () => {
    await app.close();
  });

  it('streams text-delta chunks and accumulates correct text', async () => {
    const task = await seedTask(app, 'Say hello');
    const stream = messageService.generateStream({
      taskId: task.id,
      userPrompt: 'Say hello',
      agentId: agent.id,
    });

    const { chunks, result } = await collectGeneratorResult(stream);

    const textDeltas = chunks.filter((c: any) => c.type === 'text-delta');
    expect(textDeltas).toHaveLength(3);
    expect((textDeltas[0] as any).textDelta).toBe('Hello');
    expect((textDeltas[1] as any).textDelta).toBe(' World');
    expect((textDeltas[2] as any).textDelta).toBe('!');
    expect(result).toBe('Hello World!');
  });

  it('persists task messages after streaming', async () => {
    const task = await seedTask(app, 'Persist test');
    const stream = messageService.generateStream({
      taskId: task.id,
      userPrompt: 'Persist test',
      agentId: agent.id,
    });

    await collectGeneratorResult(stream);

    // Query messages directly via repository to avoid toolCalls relation issue
    const msgRepo = app.get<Repository<MessageEntity>>(
      getRepositoryToken(MessageEntity),
    );
    const messages = await msgRepo.find({
      where: { task: { id: task.id } },
      order: { createdAt: 'ASC' },
    });
    expect(messages.length).toBeGreaterThanOrEqual(2);

    const userMsg = messages.find((m) => m.role === 'user');
    const assistantMsg = messages.find((m) => m.role === 'assistant');
    expect(userMsg).toBeDefined();
    expect(assistantMsg).toBeDefined();
    expect(assistantMsg!.content).toBe('Hello World!');
  });
});



// ===========================================================================
// 2. Edge Cases
// ===========================================================================
describe('Streaming integration — Edge cases', () => {
  let app: INestApplication;
  let model: ModelEntity;

  beforeAll(async () => {
    ({ app } = await createTestAppWithMockAi());
    model = await seedProviderAndModel(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('executes agent without model configured — throws error', async () => {
    const agentRepo = app.get<Repository<AgentEntity>>(
      getRepositoryToken(AgentEntity),
    );
    const agentWithoutModel = await agentRepo.save(
      agentRepo.create({
        name: 'NoModelAgent',
        description: 'Agent without model',
        systemPrompt: 'test',
      }),
    );

    const task = await seedTask(app, 'test');
    const messageService = app.get(MessageService);
    const stream = messageService.generateStream({
      taskId: task.id,
      userPrompt: 'test',
      agentId: agentWithoutModel.id,
    });

    await expect(collectGeneratorResult(stream)).rejects.toThrow();
  });

  it('stream that errors mid-response captures the error', async () => {
    const errorApp = (await createTestAppWithMockAi(ErrorMidStreamAiAdapter as any)).app;

    const errorModel = await seedProviderAndModel(errorApp);
    const errorAgent = await seedAgent(errorApp, errorModel, 'MidErrorAgent');
    const errorTask = await seedTask(errorApp, 'will fail mid-stream');
    const messageService = errorApp.get(MessageService);

    const stream = messageService.generateStream({
      taskId: errorTask.id,
      userPrompt: 'will fail mid-stream',
      agentId: errorAgent.id,
    });

    await expect(collectGeneratorResult(stream)).rejects.toThrow('LLM connection lost');

    await errorApp.close();
  });
});
