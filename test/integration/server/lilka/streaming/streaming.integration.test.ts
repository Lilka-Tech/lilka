import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import type { INestApplication } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { GenerateTaskStepMessageUseCase } from '@/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { OutputFormat } from '@/server/shared/enums/system/output-format.enum';
import { modules } from '../setup';

// ---------------------------------------------------------------------------
// Mock AI adapter that yields predetermined stream chunks
// ---------------------------------------------------------------------------
class MockAiAdapter extends AiContract {
  async *generateStream(_data: any): AsyncGenerator<any, any, unknown> {
    yield { type: 'text-delta', text: 'Hello' } as any;
    yield { type: 'text-delta', text: ' World' } as any;
    yield { type: 'text-delta', text: '!' } as any;
    return { text: 'Hello World!', streamParts: [] };
  }

  async generateConversationTitle(): Promise<string> {
    return 'Integration title';
  }
}

// A variant that errors mid-stream
class ErrorMidStreamAiAdapter extends AiContract {
  async *generateStream(_data: any): AsyncGenerator<any, any, unknown> {
    yield { type: 'text-delta', text: 'partial' } as any;
    throw new Error('LLM connection lost');
  }

  async generateConversationTitle(): Promise<string> {
    return 'Integration title';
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

async function seedAgencyStep(app: INestApplication, agent: AgentEntity): Promise<StepEntity> {
  const agencyRepo = app.get<Repository<AgencyEntity>>(getRepositoryToken(AgencyEntity));
  const stepRepo = app.get<Repository<StepEntity>>(getRepositoryToken(StepEntity));

  const agency = await agencyRepo.save(
    agencyRepo.create({
      name: 'StreamingAgency',
      description: 'Agency for streaming integration tests',
      outputPath: '/tmp/streaming',
      outputFormat: OutputFormat.MD,
    }),
  );

  return stepRepo.save(
    stepRepo.create({
      agencyId: agency.id,
      agentId: agent.id,
      name: 'Integration step',
      description: 'Run the integration step',
      order: 0,
    }),
  );
}

async function seedTask(app: INestApplication, input = 'test input'): Promise<TaskEntity> {
  const taskRepo = app.get<Repository<TaskEntity>>(getRepositoryToken(TaskEntity));
  return taskRepo.save(
    taskRepo.create({
      type: 'raw' as TaskEntity['type'],
      input,
    } as Partial<TaskEntity>),
  ) as Promise<TaskEntity>;
}

function setStepContext(useCase: GenerateTaskStepMessageUseCase, agentId: string): void {
  (useCase as unknown as { stepContextService: unknown }).stepContextService = {
    queryTaskStepContext: async (stepId: string) => ({
      id: stepId,
      name: 'Integration step',
      description: 'Run the integration step',
      agentId,
      agentName: 'TestAgent',
    }),
  };
}

// ---------------------------------------------------------------------------
// Custom app builder that injects the mock AI adapter
// ---------------------------------------------------------------------------
async function createTestAppWithMockAi(MockClass: typeof AiContract = MockAiAdapter) {
  // We re-use createTestApp but need to override AiContract.
  // Since createTestApp already builds, we replicate the pattern with override.
  const path = require('node:path');

  const { TypeOrmModule } = require('@nestjs/typeorm');
  const { LoggerModule } = require('nestjs-pino');
  const { GlobalModule } = require('@/server/shared/modules/global.module');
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

      GlobalModule,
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
  let generateStepMessageUseCase: GenerateTaskStepMessageUseCase;
  let model: ModelEntity;
  let agent: AgentEntity;
  let step: StepEntity;

  beforeAll(async () => {
    ({ app } = await createTestAppWithMockAi());
    generateStepMessageUseCase = app.get(GenerateTaskStepMessageUseCase);
    model = await seedProviderAndModel(app);
    agent = await seedAgent(app, model);
    step = await seedAgencyStep(app, agent);
    setStepContext(generateStepMessageUseCase, agent.id);
  });

  afterAll(async () => {
    await app.close();
  });

  it('streams text-delta chunks and accumulates correct text', async () => {
    const task = await seedTask(app, 'Say hello');
    const chunks: any[] = [];
    const result = await generateStepMessageUseCase.execute({
      taskId: task.id,
      stepId: step.id,
      input: 'Say hello',
      onChunk: (chunk) => chunks.push(chunk),
    });

    const textDeltas = chunks.filter((c: any) => c.type === 'text-delta');
    expect(textDeltas).toHaveLength(3);
    expect((textDeltas[0] as any).text).toBe('Hello');
    expect((textDeltas[1] as any).text).toBe(' World');
    expect((textDeltas[2] as any).text).toBe('!');
    expect(result.output).toBe('Hello World!');
  });

  it('persists task messages after streaming', async () => {
    const task = await seedTask(app, 'Persist test');
    await generateStepMessageUseCase.execute({
      taskId: task.id,
      stepId: step.id,
      input: 'Persist test',
    });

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

    const step = await seedAgencyStep(app, agentWithoutModel);
    const task = await seedTask(app, 'test');
    const useCase = app.get(GenerateTaskStepMessageUseCase);
    setStepContext(useCase, agentWithoutModel.id);

    const promise = useCase.execute({
      taskId: task.id,
      stepId: step.id,
      input: 'test',
    });

    await expect(promise).rejects.toThrow();
  });

  it('stream that errors mid-response captures the error', async () => {
    const errorApp = (await createTestAppWithMockAi(ErrorMidStreamAiAdapter as any)).app;

    const errorModel = await seedProviderAndModel(errorApp);
    const errorAgent = await seedAgent(errorApp, errorModel, 'MidErrorAgent');
    const errorStep = await seedAgencyStep(errorApp, errorAgent);
    const errorTask = await seedTask(errorApp, 'will fail mid-stream');
    const useCase = errorApp.get(GenerateTaskStepMessageUseCase);
    setStepContext(useCase, errorAgent.id);

    const promise = useCase.execute({
      taskId: errorTask.id,
      stepId: errorStep.id,
      input: 'will fail mid-stream',
    });

    await expect(promise).rejects.toThrow('LLM connection lost');

    await errorApp.close();
  });
});
