import { describe, it, expect, beforeAll, afterAll } from 'bun:test';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import type { Repository } from 'typeorm';
import { getRepositoryToken } from '@nestjs/typeorm';
import { createTestApp, modules } from '../setup';
import { AiContract } from '@/server/modules/messages/domain/contracts/ai.contract';
import { AgencyService } from '@/server/modules/agencies/domain/services/agency.service';
import { AgentService } from '@/server/modules/agents/domain/services/agent.service';
import { MessageService } from '@/server/modules/messages/domain/services/message.service';
import { StepService } from '@/server/modules/steps/domain/services/step.service';
import { StepExecutionService } from '@/server/modules/steps/domain/services/step-execution.service';
import { ExecutionService } from '@/server/modules/execution/domain/services/execution.service';
import { TaskExecutionService } from '@/server/modules/tasks/domain/services/task-execution.service';
import { TaskRepository } from '@/server/modules/tasks/domain/repositories/task.repository';
import { ProviderEntity } from '@/server/modules/providers/domain/entities/provider.entity';
import { ModelEntity } from '@/server/modules/models/domain/entities/model.entity';
import { AgentEntity } from '@/server/modules/agents/domain/entities/agent.entity';
import { StepEntity } from '@/server/modules/steps/domain/entities/step.entity';
import { MessageEntity } from '@/server/modules/messages/domain/entities/message.entity';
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
  const { HelpersModule } = require('@/server/common/helpers/helpers.module');
  const { BridgeModule } = require('@/server/modules/bridge/bridge.module');
  const { WorkspaceToolsProvider } = require('@/server/modules/tools/outbound/ports/tools/workspace-tools.provider');
  const { WorkspaceToolsPermissionsSeed } = require('@/server/modules/tools/outbound/seed/workspace-tools-permissions.seed');
  const { ProvidersSeed } = require('@/server/modules/providers/outbound/seed/provider.seed');
  const { ModelPreferenceSeed } = require('@/server/modules/user-settings/outbound/seed/model-preference.seed');
  const { ToolsSeed } = require('@/server/modules/tools/outbound/seed/tool.seed');
  const { Injectable } = require('@nestjs/common');

  @Injectable()
  class NoOpSeed {
    async onApplicationBootstrap() {}
  }

  const entitiesPath = path.join(__dirname, '../../../src/**/*.entity{.ts,.js}');

  const allModules = [
    modules.agencies,
    modules.steps,
    modules.execution,
    modules.providers,
    modules.models,
    modules.agents,
    modules.tools,
    modules.conversations,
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
      BridgeModule,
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
  let executionService: ExecutionService;
  let model: ModelEntity;
  let agent: AgentEntity;

  beforeAll(async () => {
    ({ app } = await createTestAppWithMockAi());
    messageService = app.get(MessageService);
    executionService = app.get(ExecutionService);
    model = await seedProviderAndModel(app);
    agent = await seedAgent(app, model);
  });

  afterAll(async () => {
    await app.close();
  });

  it('streams text-delta chunks and accumulates correct text', async () => {
    const stream = messageService.generateStream(agent, {
      userPrompt: 'Say hello',
      conversationId: crypto.randomUUID(),
    });

    const { chunks, result } = await collectGeneratorResult(stream);

    const textDeltas = chunks.filter((c: any) => c.type === 'text-delta');
    expect(textDeltas).toHaveLength(3);
    expect((textDeltas[0] as any).textDelta).toBe('Hello');
    expect((textDeltas[1] as any).textDelta).toBe(' World');
    expect((textDeltas[2] as any).textDelta).toBe('!');
    expect(result).toBe('Hello World!');
  });

  it('persists conversation messages after streaming', async () => {
    const conversationId = crypto.randomUUID();
    const stream = messageService.generateStream(agent, {
      userPrompt: 'Persist test',
      conversationId,
    });

    await collectGeneratorResult(stream);

    // Query messages directly via repository to avoid toolCalls relation issue
    const msgRepo = app.get<Repository<MessageEntity>>(
      getRepositoryToken(MessageEntity),
    );
    const messages = await msgRepo.find({
      where: { conversation: { id: conversationId } },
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
// 2. Agency Step Sequence Execution
// ===========================================================================
describe('Streaming integration — Agency step sequence execution', () => {
  let app: INestApplication;
  let agencyService: AgencyService;
  let stepService: StepService;
  let executionService: ExecutionService;
  let model: ModelEntity;

  beforeAll(async () => {
    ({ app } = await createTestAppWithMockAi());
    agencyService = app.get(AgencyService);
    stepService = app.get(StepService);
    executionService = app.get(ExecutionService);
    model = await seedProviderAndModel(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('executes 2-step agency and creates execution records', async () => {
    const agent1 = await seedAgent(app, model, 'StepAgent1');
    const agent2 = await seedAgent(app, model, 'StepAgent2');

    const agency = await agencyService.createAgency({
      name: 'TwoStepAgency',
      description: 'Agency with two steps',
      outputPath: '/tmp/test-output',
      outputFormat: 'md',
      enableDirectChat: false,
    });

    // createAgency auto-creates an entrypoint step; assign agent1 to it
    const agencyDetail = await agencyService.queryAgencyById(agency.id);
    const entrypointStep = agencyDetail!.steps[0];
    await stepService.updateStep({
      id: entrypointStep.id,
      agentId: agent1.id,
    });

    // Create second step
    await stepService.createStep({
      agencyId: agency.id,
      name: 'Second Step',
      description: 'Process output of first step',
      order: 1,
      agentId: agent2.id,
    });

    const stream = agencyService.executeAgency({ agencyId: agency.id, input: 'seed-input' });
    const { chunks, result } = await collectGeneratorResult(stream);

    // Both steps produce text-delta chunks
    const textDeltas = chunks.filter((c: any) => c.type === 'text-delta');
    // Each step produces 3 chunks = 6 total
    expect(textDeltas.length).toBe(6);

    // Final output is from the last step
    expect(result).toBe('Hello World!');

    // Verify execution records were created (step executions + agency execution)
    const executions = await executionService.queryExecutionHistoriesByAgency(agency.id);
    // At least 1 agency execution record
    const agencyExecutions = executions.filter((e) => e.type === 'agency');
    expect(agencyExecutions.length).toBeGreaterThanOrEqual(1);
    expect(agencyExecutions[0].output).toBe('Hello World!');

    // Step executions
    const stepExecutions = await executionService.queryExecutionHistoriesByType('step');
    expect(stepExecutions.length).toBeGreaterThanOrEqual(2);
  });
});

// ===========================================================================
// 3. Agency with Parallel Steps
// ===========================================================================
describe('Streaming integration — Agency with parallel steps', () => {
  let app: INestApplication;
  let agencyService: AgencyService;
  let stepService: StepService;
  let model: ModelEntity;

  beforeAll(async () => {
    ({ app } = await createTestAppWithMockAi());
    agencyService = app.get(AgencyService);
    stepService = app.get(StepService);
    model = await seedProviderAndModel(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('executes parallel children and combines outputs', async () => {
    const agent1 = await seedAgent(app, model, 'ParallelAgent1');
    const agent2 = await seedAgent(app, model, 'ParallelAgent2');

    const agency = await agencyService.createAgency({
      name: 'ParallelAgency',
      description: 'Agency with parallel steps',
      outputPath: '/tmp/test-parallel',
      outputFormat: 'md',
      enableDirectChat: false,
    });

    const agencyDetail = await agencyService.queryAgencyById(agency.id);
    const parentStep = agencyDetail!.steps[0];

    // The entrypoint step has no agent by default — it acts as a parallel container

    // Create parallel children under the parent
    await stepService.createStep({
      agencyId: agency.id,
      name: 'Parallel Child 1',
      order: 0,
      agentId: agent1.id,
      parentId: parentStep.id,
    });

    await stepService.createStep({
      agencyId: agency.id,
      name: 'Parallel Child 2',
      order: 1,
      agentId: agent2.id,
      parentId: parentStep.id,
    });

    const stream = agencyService.executeAgency({
      agencyId: agency.id,
      input: 'parallel-input',
    });

    const { chunks, result } = await collectGeneratorResult(stream);

    // Both children produce text-delta chunks
    const textDeltas = chunks.filter((c: any) => c.type === 'text-delta');
    // 3 chunks per child = 6
    expect(textDeltas.length).toBe(6);

    // Parallel outputs are combined with separator
    expect(result).toContain('Hello World!');
    expect(result).toContain('---');
  });
});

// ===========================================================================
// 4. Task Execution via Bridge
// ===========================================================================
describe('Streaming integration — Task execution via bridge', () => {
  let app: INestApplication;
  let agencyService: AgencyService;
  let stepService: StepService;
  let taskExecution: TaskExecutionService;
  let taskRepo: TaskRepository;
  let model: ModelEntity;

  beforeAll(async () => {
    ({ app } = await createTestAppWithMockAi());
    agencyService = app.get(AgencyService);
    stepService = app.get(StepService);
    taskExecution = app.get(TaskExecutionService);
    taskRepo = app.get(TaskRepository);
    model = await seedProviderAndModel(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('transitions task from pending to completed', async () => {
    const agent = await seedAgent(app, model, 'TaskAgent');

    const agency = await agencyService.createAgency({
      name: 'TaskAgency',
      description: 'Agency for task execution',
      outputPath: '/tmp/test-task',
      outputFormat: 'md',
      enableDirectChat: false,
    });

    const agencyDetail = await agencyService.queryAgencyById(agency.id);
    await stepService.updateStep({
      id: agencyDetail!.steps[0].id,
      agentId: agent.id,
    });

    const [task] = await taskRepo.createMany([
      { agencyId: agency.id, input: 'task-input' },
    ]);

    expect(task.status).toBe('pending');

    await taskExecution.execute(task.id);

    const completed = await taskRepo.findById(task.id);
    expect(completed).not.toBeNull();
    expect(completed!.status).toBe('completed');
    expect(completed!.output).toBe('Hello World!');
  });

  it('transitions task to failed on execution error', async () => {
    // Create agency with no agent on step (will pass through)
    // But we need an agency that actually errors — use one with no steps agent
    // Actually, with the mock, a step without agent just returns input, so no error.
    // We need a separate test app with the error adapter.

    const errorApp = (await createTestAppWithMockAi(ErrorMidStreamAiAdapter as any)).app;

    const errorAgencyService = errorApp.get(AgencyService);
    const errorStepService = errorApp.get(StepService);
    const errorTaskExecution = errorApp.get(TaskExecutionService);
    const errorTaskRepo = errorApp.get(TaskRepository);
    const errorModel = await seedProviderAndModel(errorApp);
    const errorAgent = await seedAgent(errorApp, errorModel, 'ErrorAgent');

    const agency = await errorAgencyService.createAgency({
      name: 'ErrorAgency',
      description: 'Agency that errors',
      outputPath: '/tmp/test-error',
      outputFormat: 'md',
      enableDirectChat: false,
    });

    const detail = await errorAgencyService.queryAgencyById(agency.id);
    await errorStepService.updateStep({
      id: detail!.steps[0].id,
      agentId: errorAgent.id,
    });

    const [task] = await errorTaskRepo.createMany([
      { agencyId: agency.id, input: 'will-fail' },
    ]);

    await errorTaskExecution.execute(task.id);

    const failed = await errorTaskRepo.findById(task.id);
    expect(failed).not.toBeNull();
    expect(failed!.status).toBe('failed');

    await errorApp.close();
  });
});

// ===========================================================================
// 5. Edge Cases
// ===========================================================================
describe('Streaming integration — Edge cases', () => {
  let app: INestApplication;
  let agencyService: AgencyService;
  let model: ModelEntity;

  beforeAll(async () => {
    ({ app } = await createTestAppWithMockAi());
    agencyService = app.get(AgencyService);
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

    const messageService = app.get(MessageService);
    const stream = messageService.generateStream(agentWithoutModel, {
      userPrompt: 'test',
      conversationId: crypto.randomUUID(),
    });

    await expect(collectGeneratorResult(stream)).rejects.toThrow();
  });

  it('executes agency with no agent on step — passes input through', async () => {
    const agency = await agencyService.createAgency({
      name: 'NoAgentAgency',
      description: 'Agency with step but no agent',
      outputPath: '/tmp/test-noagent',
      outputFormat: 'md',
      enableDirectChat: false,
    });

    // The entrypoint step has no agent by default
    const stream = agencyService.executeAgency({
      agencyId: agency.id,
      input: 'pass-through-input',
    });

    const { result } = await collectGeneratorResult(stream);
    // Step without agent returns input unchanged
    expect(result).toBe('pass-through-input');
  });

  it('stream that errors mid-response captures the error', async () => {
    const errorApp = (await createTestAppWithMockAi(ErrorMidStreamAiAdapter as any)).app;

    const errorModel = await seedProviderAndModel(errorApp);
    const errorAgent = await seedAgent(errorApp, errorModel, 'MidErrorAgent');
    const messageService = errorApp.get(MessageService);

    const stream = messageService.generateStream(errorAgent, {
      userPrompt: 'will fail mid-stream',
      conversationId: crypto.randomUUID(),
    });

    await expect(collectGeneratorResult(stream)).rejects.toThrow('LLM connection lost');

    await errorApp.close();
  });
});
