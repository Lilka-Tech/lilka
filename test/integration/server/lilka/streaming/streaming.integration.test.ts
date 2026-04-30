import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import type { INestApplication } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { GenerateStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-stream.use-case';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ProviderName } from '@/server/shared/enums/provider-name.enum';
import { collectGeneratorResult } from '../../../../utils/collect-generator-result';
import { modules } from '../setup';

// ---------------------------------------------------------------------------
// Mock AI adapter that yields predetermined stream chunks
// ---------------------------------------------------------------------------
class MockAiAdapter extends AiContract {
  async *generateStream(_data: any): AsyncGenerator<any, string, unknown> {
    yield { type: 'text-delta', textDelta: 'Hello' } as any;
    yield { type: 'text-delta', textDelta: ' World' } as any;
    yield { type: 'text-delta', textDelta: '!' } as any;
    return 'Hello World!';
  }
}

// A variant that errors mid-stream
class ErrorMidStreamAiAdapter extends AiContract {
  async *generateStream(_data: any): AsyncGenerator<any, string, unknown> {
    yield { type: 'text-delta', textDelta: 'partial' } as any;
    throw new Error('LLM connection lost');
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
async function seedProviderAndModel(app: INestApplication): Promise<ModelEntity> {
  const providerRepo = app.get<Repository<ProviderEntity>>(getRepositoryToken(ProviderEntity));
  const modelRepo = app.get<Repository<ModelEntity>>(getRepositoryToken(ModelEntity));

  const provider = await providerRepo.save(
    providerRepo.create({
      name: ProviderName.OLLAMA,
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

async function seedAgent(app: INestApplication, model: ModelEntity, name = 'TestAgent'): Promise<AgentEntity> {
  const agentRepo = app.get<Repository<AgentEntity>>(getRepositoryToken(AgentEntity));

  return agentRepo.save(
    agentRepo.create({
      name,
      description: 'Agent for integration tests',
      systemPrompt: 'You are a test assistant.',
      model,
    }),
  );
}

async function seedTask(app: INestApplication, input = 'test input'): Promise<TaskEntity> {
  const taskRepo = app.get<Repository<TaskEntity>>(getRepositoryToken(TaskEntity));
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
  const { HttpModule } = require('@/server/shared/common/http.module');
  const { WorkspaceToolsProvider } = require('@/server/lilka/tools/outbound/registry/tools/lilka-workspace-tools/workspace-tools.provider');
  const { WorkspaceToolsPermissionsSeed } = require('@/server/lilka/tools/outbound/seed/workspace-tools-permissions.seed');
  const { ProvidersSeed } = require('@/server/lilka/providers/outbound/seed/provider.seed');
  const { ModelPreferenceSeed } = require('@/server/lilka/user-settings/outbound/seed/model-preference.seed');
  const { ToolsSeed } = require('@/server/lilka/tools/outbound/seed/tool.seed');
  const { Injectable } = require('@nestjs/common');
  const { Test } = require('@nestjs/testing');

  @Injectable()
  class NoOpSeed {
    async onApplicationBootstrap() {}
  }

  const entitiesPath = path.join(__dirname, '../../../../../src/**/*.entity{.ts,.js}');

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
    modules.messages,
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
      HttpModule,
      LoggerModule.forRoot({
        pinoHttp: {
          transport: { target: 'pino-pretty', options: { singleLine: true } },
        },
      }),
      ...allModules,
    ],
  });

  builder.overrideProvider(AiContract).useClass(MockClass);

  try {
    builder.overrideProvider(ProvidersSeed).useClass(NoOpSeed);
  } catch {}
  try {
    builder.overrideProvider(ModelPreferenceSeed).useClass(NoOpSeed);
  } catch {}
  try {
    builder.overrideProvider(ToolsSeed).useClass(NoOpSeed);
  } catch {}
  try {
    builder.overrideProvider(WorkspaceToolsProvider).useClass(NoOpSeed);
  } catch {}
  try {
    builder.overrideProvider(WorkspaceToolsPermissionsSeed).useClass(NoOpSeed);
  } catch {}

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
  let generateStreamUseCase: GenerateStreamUseCase;
  let model: ModelEntity;
  let agent: AgentEntity;

  beforeAll(async () => {
    ({ app } = await createTestAppWithMockAi());
    generateStreamUseCase = app.get(GenerateStreamUseCase);
    model = await seedProviderAndModel(app);
    agent = await seedAgent(app, model);
  });

  afterAll(async () => {
    await app.close();
  });

  it('streams text-delta chunks and accumulates correct text', async () => {
    const task = await seedTask(app, 'Say hello');
    const stream = generateStreamUseCase.execute({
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
    const stream = generateStreamUseCase.execute({
      taskId: task.id,
      userPrompt: 'Persist test',
      agentId: agent.id,
    });

    await collectGeneratorResult(stream);

    // Allow async message persistence to complete
    await new Promise((resolve) => setTimeout(resolve, 200));

    // Query messages directly via repository to avoid toolCalls relation issue
    const msgRepo = app.get<Repository<MessageEntity>>(getRepositoryToken(MessageEntity));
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
  let _model: ModelEntity;

  beforeAll(async () => {
    ({ app } = await createTestAppWithMockAi());
    _model = await seedProviderAndModel(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('executes agent without model configured — throws error', async () => {
    const agentRepo = app.get<Repository<AgentEntity>>(getRepositoryToken(AgentEntity));
    const agentWithoutModel = await agentRepo.save(
      agentRepo.create({
        name: 'NoModelAgent',
        description: 'Agent without model',
        systemPrompt: 'test',
      }),
    );

    const task = await seedTask(app, 'test');
    const useCase = app.get(GenerateStreamUseCase);
    const stream = useCase.execute({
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
    const useCase = errorApp.get(GenerateStreamUseCase);

    const stream = useCase.execute({
      taskId: errorTask.id,
      userPrompt: 'will fail mid-stream',
      agentId: errorAgent.id,
    });

    await expect(collectGeneratorResult(stream)).rejects.toThrow('LLM connection lost');

    await errorApp.close();
  });
});
