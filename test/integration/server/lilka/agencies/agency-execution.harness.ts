import 'reflect-metadata';
import { Injectable } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { createTRPCClient, httpLink, type TRPCClient } from '@trpc/client';
import { PARAMS_PROVIDER_TOKEN } from 'nestjs-pino';
import { AppRouterHost } from 'nestjs-trpc';
import { DataSource } from 'typeorm';
import type { AppRouter } from '@/client/lilka/trpc/server';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { LilkaBootstrapOrchestrator } from '@/server/lilka/bootstrap/lilka-bootstrap.orchestrator';
import { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { TaskCancelledError } from '@/server/lilka/tasks/domain/errors/task-cancelled.error';
import { ToolBootstrapService } from '@/server/lilka/tools/outbound/bootstrap/tool-bootstrap.service';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { DesktopTrpcContext } from '@/server/lilka/user-settings/inbound/middlewares/desktop-trpc.context';
import { ModelPreferenceSeed } from '@/server/lilka/user-settings/outbound/seed/model-preference.seed';
import type { AgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';
import { CONTEXT_COMPRESSION_INPUT_PROMPT, CONTEXT_COMPRESSOR_AGENT_ID } from '@/server/shared/constants/context-compressor.constants';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AgentContextStrategy } from '@/server/shared/enums/agents/agent-context-strategy.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { installHttpOwnership } from '@/server/shared/helpers/http/install-http-ownership';
import { attachLocalSubscriptions } from '@/server/shared/helpers/http/local-subscriptions';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import { createTempWorkspace, overrideProcessEnv } from '../../../../harnesses/temp-workspace';

export type MockFixture = MessageStreamChunk[];
type MockDelayChunk = { type: 'mock-delay'; ms: number };

function isMockDelayChunk(chunk: MessageStreamChunk): chunk is MockDelayChunk {
  return typeof chunk === 'object' && chunk !== null && 'type' in chunk && chunk.type === 'mock-delay';
}

async function waitWithAbort(ms: number, abortSignal?: AbortSignal): Promise<void> {
  if (!abortSignal) {
    await new Promise((resolve) => setTimeout(resolve, ms));
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      abortSignal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      abortSignal.removeEventListener('abort', onAbort);
      reject(new TaskCancelledError());
    };
    if (abortSignal.aborted) {
      clearTimeout(timer);
      reject(new TaskCancelledError());
      return;
    }
    abortSignal.addEventListener('abort', onAbort, { once: true });
  });
}

@Injectable()
class NoOpSeed {
  async onApplicationBootstrap(): Promise<void> {}
  async runBootstrap(): Promise<void> {}
  async runPostListenBootstrap(): Promise<void> {}
  async seed(): Promise<void> {}
  async seedPermissions(): Promise<void> {}
  async whenModelsSynced(): Promise<void> {}
}

export class DeterministicAgencyAiAdapter extends AiContract {
  private fixtures = new Map<string, MockFixture[]>();
  private stepFixtures = new Map<string, MockFixture[]>();
  private sequentialFixtures: MockFixture[] = [];
  private requestLog: Array<{ agentName: string; taskId?: string; stepId?: string | null; parsedPrompt: unknown; taskMissionContext: unknown }> = [];
  private defaultFixture: MockFixture = [
    { type: 'text-delta', text: 'Mock response' },
    { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } },
  ];

  registerFixture(agentName: string, fixture: MockFixture): void {
    const existing = this.fixtures.get(agentName) ?? [];
    existing.push(fixture);
    this.fixtures.set(agentName, existing);
  }

  registerStepFixture(stepId: string, fixture: MockFixture): void {
    const existing = this.stepFixtures.get(stepId) ?? [];
    existing.push(fixture);
    this.stepFixtures.set(stepId, existing);
  }

  registerSequentialFixture(fixture: MockFixture): void {
    this.sequentialFixtures.push(fixture);
  }

  clearFixtures(): void {
    this.fixtures.clear();
    this.stepFixtures.clear();
    this.sequentialFixtures = [];
    this.requestLog = [];
  }

  getRequestLog() {
    return structuredClone(this.requestLog);
  }

  private resolveFixture(data: { agent: { name: string }; taskContext?: { stepId: string | null } | undefined }): MockFixture {
    const stepId = data.taskContext?.stepId;
    if (stepId) {
      const stepQueue = this.stepFixtures.get(stepId);
      if (stepQueue?.length) return stepQueue.shift()!;
    }
    const agentQueue = this.fixtures.get(data.agent.name);
    if (agentQueue?.length) return agentQueue.shift()!;
    for (const queue of this.fixtures.values()) {
      if (queue.length) return queue.shift()!;
    }
    if (this.sequentialFixtures.length) return this.sequentialFixtures.shift()!;
    return this.defaultFixture;
  }

  async *generateStream(data: {
    agent: { name: string };
    taskContext?: { taskId: string; stepId: string | null; agencyId: string | null };
    abortSignal?: AbortSignal;
    [key: string]: unknown;
  }): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    this.requestLog.push({
      agentName: data.agent.name,
      taskId: data.taskContext?.taskId,
      stepId: data.taskContext?.stepId,
      parsedPrompt: data.parsedPrompt ?? data.userPrompt,
      taskMissionContext: data.taskMissionContext,
    });
    const chunks = this.resolveFixture(data);
    let text = '';
    for (const chunk of chunks) {
      if (isMockDelayChunk(chunk)) {
        await waitWithAbort(chunk.ms, data.abortSignal);
        continue;
      }
      if (chunk.type === 'text-delta') text += chunk.text;
      if (chunk.type === 'error') {
        throw new Error(typeof chunk.error === 'string' ? chunk.error : 'Mock AI error');
      }
      yield chunk;
    }
    return {
      text,
      streamParts: chunks.map((chunk) => ({ ...chunk })),
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
      finishReason: 'stop',
    };
  }

  async generateConversationTitle(): Promise<string> {
    return 'Agency Integration Conversation';
  }
}

export type SeedStepInput = {
  name: string;
  order: number;
  agentName?: string;
  subAgencyId?: string;
  allowedNextStepNames?: string[];
  maxRetries?: number;
  numberOfReexecutions?: number;
  parentStepName?: string;
  parallelChildren?: SeedStepInput[];
  stepKind?: 'normal' | 'quality_gate' | 'final';
};

export type SeedPayload = {
  agencyName: string;
  agencyDescription?: string;
  agents: string[];
  acpAgents?: string[];
  steps: SeedStepInput[];
  subAgencies?: SeedPayload[];
};

export type SeedResult = {
  agencyId: string;
  agentIds: Record<string, string>;
  stepIds: Record<string, string>;
  subAgencies?: Record<string, SeedResult>;
};

export type StepExecution = {
  stepId: string;
  stepName: string;
  agentId?: string | null;
  agentName?: string | null;
  input: string;
  output?: string | null;
  status: string;
  attempt?: number;
  validation?: { status: string; feedback?: string } | null;
};

export type TaskResult = {
  id: string;
  status: string;
  input: string;
  output?: string | null;
  stepExecutions?: StepExecution[] | null;
};

export function textResponse(text: string): MockFixture {
  return [
    { type: 'text-delta', text },
    { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } },
  ];
}

export function sendTaskResponse(instruction: string, targetStepId?: string, label?: AgencyOutcomeLabel): MockFixture {
  const toolCallId = `send-task-${crypto.randomUUID()}`;
  return [
    {
      type: 'tool-call',
      toolCallId,
      toolName: 'send_task',
      input: { instruction, targetStepId: targetStepId ?? null, ...(label ? { label } : {}) },
    },
    { type: 'tool-result', toolCallId, toolName: 'send_task', output: { success: true } },
    { type: 'text-delta', text: instruction.slice(0, 80) },
    { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } },
  ];
}

export function finalizeAgencyTaskResponse(
  finalStepId: string,
  instruction = 'Task finalized successfully',
  label: AgencyOutcomeLabel = 'concluído',
): MockFixture {
  return sendTaskResponse(instruction, finalStepId, label);
}

export function completeSubagencyResponse(output: string, finalStepId: string): MockFixture {
  return sendTaskResponse(output, finalStepId, 'concluído');
}

export function qualityGatePass(feedback = 'Approved'): MockFixture {
  return textResponse(JSON.stringify({ passed: true, feedback }));
}

export function qualityGateFail(feedback: string): MockFixture {
  return textResponse(JSON.stringify({ passed: false, feedback }));
}

export function errorResponse(message: string): MockFixture {
  return [{ type: 'error', error: message }];
}

export function slowResponse(iterations: number, text = 'word', delayMs = 30): MockFixture {
  const chunks: MockFixture = [];
  for (let i = 0; i < iterations; i++) {
    chunks.push({ type: 'mock-delay', ms: delayMs } as unknown as MessageStreamChunk);
    chunks.push({ type: 'text-delta', text: `${text}${i} ` });
  }
  chunks.push({ type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 10, outputTokens: iterations, totalTokens: 10 + iterations } });
  return chunks;
}

export async function pollUntil(predicate: () => Promise<boolean>, timeoutMs = 10_000, intervalMs = 100): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`Condition did not become true within ${timeoutMs}ms`);
}

async function seedAgency(app: NestFastifyApplication, seed: SeedPayload): Promise<SeedResult> {
  for (const container of seed.steps) {
    const routedBranch = container.parallelChildren?.find((child) => child.allowedNextStepNames?.length);
    if (routedBranch) {
      throw new Error(`Parallel branch "${routedBranch.name}" cannot own workflow routes; its parent owns the continuation.`);
    }
  }

  const ds = app.get(DataSource);
  const providerRepo = ds.getRepository('ProviderEntity');
  let provider = await providerRepo.findOne({ where: { name: 'integration-agency-provider' } });
  if (!provider) {
    provider = await providerRepo.save({
      name: 'integration-agency-provider',
      type: 'openai',
      apiKey: 'fake-key',
      baseUrl: 'https://api.fake.invalid/v1',
    });
  }

  const modelRepo = ds.getRepository('ModelEntity');
  let model = await modelRepo.findOne({ where: { name: 'integration-agency-model' } });
  if (!model) {
    model = await modelRepo.save({ name: 'integration-agency-model', provider: { id: provider.id } });
  }

  const agentRepo = ds.getRepository('AgentEntity');
  const agentIds: Record<string, string> = {};
  const acpAgentNames = new Set(seed.acpAgents ?? []);
  let acpProvider: { id: string } | null = null;

  for (const agentName of seed.agents) {
    let agent = await agentRepo.findOne({ where: { name: agentName } });
    if (!agent) {
      if (acpAgentNames.has(agentName)) {
        if (!acpProvider) {
          const acpProviderRepo = ds.getRepository('AcpProviderEntity');
          acpProvider = await acpProviderRepo.save({
            name: 'integration-acp-provider',
            command: '/usr/bin/true',
            args: ['acp'],
          });
        }
        agent = await agentRepo.save({
          name: agentName,
          description: `Integration ACP agent: ${agentName}`,
          type: 'acp',
          acpProvider: { id: acpProvider.id },
          executionSequence: [{ type: 'acp', id: acpProvider.id }],
          systemPrompt: `You are ${agentName}`,
        });
      } else {
        agent = await agentRepo.save({
          name: agentName,
          description: `Integration agent: ${agentName}`,
          model: { id: model.id },
          executionSequence: [{ type: 'model', id: model.id }],
          systemPrompt: `You are ${agentName}`,
        });
      }
    }
    agentIds[agentName] = agent.id;
  }

  const subAgencyResults: Record<string, SeedResult> = {};
  for (const subSeed of seed.subAgencies ?? []) {
    subAgencyResults[subSeed.agencyName] = await seedAgency(app, subSeed);
  }

  const createAgency = app.get(CreateAgencyUseCase);
  const agency = await createAgency.execute({
    name: seed.agencyName,
    description: seed.agencyDescription ?? `Integration agency: ${seed.agencyName}`,
    outputFormat: 'md',
  });

  const createStep = app.get(CreateStepUseCase);
  const stepIds: Record<string, string> = {};

  for (const stepInput of seed.steps) {
    const agentId = stepInput.agentName ? agentIds[stepInput.agentName] : undefined;
    const subAgencyId = stepInput.subAgencyId ? (subAgencyResults[stepInput.subAgencyId]?.agencyId ?? stepInput.subAgencyId) : undefined;
    const step = await createStep.execute({
      agencyId: agency.id,
      name: stepInput.name,
      agentId,
      subAgencyId,
      maxRetries: stepInput.maxRetries ?? 3,
      numberOfReexecutions: stepInput.numberOfReexecutions,
    });
    stepIds[stepInput.name] = step.id;
  }

  const stepRepo = ds.getRepository('StepEntity');

  for (const stepInput of seed.steps) {
    if (stepInput.parentStepName && stepIds[stepInput.parentStepName]) {
      await stepRepo.update(stepIds[stepInput.name], { parentId: stepIds[stepInput.parentStepName] });
    }

    const stepIndex = seed.steps.indexOf(stepInput);
    const nextNames = stepInput.allowedNextStepNames ?? (stepIndex < seed.steps.length - 1 ? [seed.steps[stepIndex + 1].name] : []);
    if (nextNames.length) {
      const allowedNextStepIds = nextNames.map((name) => stepIds[name]).filter((id): id is string => !!id);
      if (allowedNextStepIds.length) {
        await stepRepo.update(stepIds[stepInput.name], { allowedNextStepIds });
      }
    }

    if (stepInput.stepKind) {
      await stepRepo.update(stepIds[stepInput.name], { stepKind: stepInput.stepKind });
    }

    if (stepInput.parallelChildren?.length) {
      for (const child of stepInput.parallelChildren) {
        const childAgentId = child.agentName ? agentIds[child.agentName] : undefined;
        const childStep = await createStep.execute({
          agencyId: agency.id,
          name: child.name,
          agentId: childAgentId,
          subAgencyId: undefined,
          maxRetries: 3,
          parentId: stepIds[stepInput.name],
        });
        stepIds[child.name] = childStep.id;
        if (child.allowedNextStepNames?.length) {
          const allowedNextStepIds = child.allowedNextStepNames.map((name) => stepIds[name]).filter((id): id is string => !!id);
          if (allowedNextStepIds.length) {
            await stepRepo.update(childStep.id, { allowedNextStepIds });
          }
        }
      }
    }
  }

  const finalStep = await app.get(AgencyFinalStepService).ensureFinalStep(agency.id);
  stepIds.Finalizado = finalStep.id;
  for (const step of seed.steps) {
    if (step.allowedNextStepNames?.includes('Finalizado')) {
      await stepRepo.update(stepIds[step.name], { allowedNextStepIds: step.allowedNextStepNames.map((name) => stepIds[name]) });
    }
  }

  return { agencyId: agency.id, agentIds, stepIds, subAgencies: Object.keys(subAgencyResults).length ? subAgencyResults : undefined };
}

export interface AgencyExecutionHarness {
  readonly app: NestFastifyApplication;
  readonly trpcClient: TRPCClient<AppRouter>;
  readonly mockAi: DeterministicAgencyAiAdapter;
  seed(payload: SeedPayload): Promise<SeedResult>;
  registerStepFixture(stepId: string, fixture: MockFixture): void;
  registerSequentialFixture(fixture: MockFixture): void;
  registerFixture(agentName: string, fixture: MockFixture): void;
  clearFixtures(): void;
  generationRequests(): Array<{ agentName: string; taskId?: string; stepId?: string | null; parsedPrompt: unknown; taskMissionContext?: unknown }>;
  createAndStartTask(agencyId: string, input: string): Promise<{ id: string }>;
  queryTask(taskId: string): Promise<TaskResult>;
  queryTasksByAgency(agencyId: string): Promise<TaskResult[]>;
  waitForTask(taskId: string, timeoutMs?: number): Promise<TaskResult>;
  waitForAgencyWorkflow(agencyId: string, timeoutMs?: number): Promise<TaskResult[]>;
  cancelTask(taskId: string): Promise<void>;
  close(): Promise<void>;
}

export async function createAgencyExecutionHarness(prefix = 'lilka-agency-exec-'): Promise<AgencyExecutionHarness> {
  const workspace = createTempWorkspace(prefix, { dotAgents: true });
  const dataDir = workspace.mkdir('data');
  const restoreEnv = overrideProcessEnv({
    LILKA_DATA_DIR: dataDir,
    LILKA_DATABASE_PATH: workspace.path('data', 'lilka.db'),
    LILKA_AGENTS_HOME: workspace.dotAgentsDir,
    LILKA_MEMORY_USER_ROOT: workspace.mkdir('memory/users'),
    LILKA_MEMORY_PROJECT_ROOT: workspace.mkdir('memory/projects'),
    LILKA_LOG_LEVEL: 'silent',
    LILKA_COMPACT_LOGS: 'true',
  });

  const mockAi = new DeterministicAgencyAiAdapter();
  let app: NestFastifyApplication | null = null;
  let subscriptions: ReturnType<typeof attachLocalSubscriptions> | null = null;

  try {
    const { AppModule } = await import('@/server/lilka/app.module.js');
    const builder = Test.createTestingModule({ imports: [AppModule] });
    builder.overrideProvider(PARAMS_PROVIDER_TOKEN).useValue({
      pinoHttp: { level: 'silent', autoLogging: false, quietReqLogger: true },
    });
    builder.overrideProvider(AiContract).useValue(mockAi);
    builder.overrideProvider(AcpStreamAdapter).useFactory({
      factory: () => ({
        generateStream: (params: Parameters<AcpStreamAdapter['generateStream']>[0]) =>
          mockAi.generateStream({
            agent: params.agent,
            taskContext: undefined,
            abortSignal: params.abortSignal,
          }),
      }),
    });
    for (const seedToken of [ProvidersSeed, ModelPreferenceSeed, ToolBootstrapService, WorkspaceToolsPermissionsSeed]) {
      builder.overrideProvider(seedToken).useClass(NoOpSeed);
    }

    const moduleRef = await builder.compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ logger: false }), { logger: false });
    const fastify = app.getHttpAdapter().getInstance();
    installHttpOwnership(fastify);
    await app.init();

    subscriptions = attachLocalSubscriptions(app.getHttpServer(), app.get(AppRouterHost).appRouter, () => app!.get(DesktopTrpcContext).create());
    fastify.addHook('preClose', async () => subscriptions?.close());

    const existingAgents = await app.get(QueryAgentsUseCase).execute();
    if (!existingAgents.some((agent) => agent.id === CONTEXT_COMPRESSOR_AGENT_ID)) {
      await app.get(CreateAgentUseCase).execute(
        {
          id: CONTEXT_COMPRESSOR_AGENT_ID,
          name: 'Context Compressor',
          description: 'Integration fixture agent for context compression.',
          type: AgentType.SYSTEM,
          systemPrompt: CONTEXT_COMPRESSION_INPUT_PROMPT,
          toolUseMode: AgentCapabilityMode.DISCOVERY,
          skillUseMode: AgentCapabilityMode.DISCOVERY,
          mcpUseMode: AgentCapabilityMode.DISCOVERY,
          contextStrategy: AgentContextStrategy.SLIDING_WINDOW,
          injectSkillMarkdown: false,
          injectKnowledgeContext: false,
          injectProjectMemory: false,
          injectUserMemory: false,
          temperature: 0.2,
          toolCallPermissions: [],
        },
        { nativeIdentityMigration: true },
      );
    }

    await app.listen(0, '127.0.0.1');
    const orchestrator = moduleRef.get(LilkaBootstrapOrchestrator, { strict: false });
    await orchestrator?.whenDeferredBootstrapComplete();

    const address = app.getHttpServer().address() as { port: number };
    const trpcClient = createTRPCClient<AppRouter>({
      links: [httpLink({ url: `http://127.0.0.1:${address.port}/trpc` })],
    });

    const queryTask = async (taskId: string): Promise<TaskResult> => {
      return (await trpcClient.taskRouter.queryTaskById.query({ id: taskId })) as unknown as TaskResult;
    };

    const queryTasksByAgency = async (agencyId: string): Promise<TaskResult[]> => {
      return (await trpcClient.taskRouter.queryTasksByAgency.query({ agencyId })) as unknown as TaskResult[];
    };

    return {
      app,
      trpcClient,
      mockAi,
      seed: (payload) => seedAgency(app!, payload),
      registerStepFixture: (stepId, fixture) => mockAi.registerStepFixture(stepId, fixture),
      registerSequentialFixture: (fixture) => mockAi.registerSequentialFixture(fixture),
      registerFixture: (agentName, fixture) => mockAi.registerFixture(agentName, fixture),
      clearFixtures: () => mockAi.clearFixtures(),
      generationRequests: () => mockAi.getRequestLog(),
      async createAndStartTask(agencyId, input) {
        const task = await trpcClient.taskRouter.createTask.mutate({
          type: TaskType.AGENCY,
          agencyId,
          input,
          autoStart: false,
        });
        await trpcClient.taskRouter.startTask.mutate({ id: task.id });
        return { id: task.id };
      },
      queryTask,
      queryTasksByAgency,
      async waitForTask(taskId, timeoutMs = 30_000) {
        const start = Date.now();
        let lastTask: TaskResult | null = null;
        while (Date.now() - start < timeoutMs) {
          const task = await queryTask(taskId);
          lastTask = task;
          if (['completed', 'failed', 'cancelled'].includes(task.status)) return task;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        throw new Error(`Task ${taskId} did not complete within ${timeoutMs}ms. Last state: ${JSON.stringify(lastTask)}`);
      },
      async waitForAgencyWorkflow(agencyId, timeoutMs = 45_000) {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
          const tasks = await queryTasksByAgency(agencyId);
          if (tasks.length > 0 && tasks.every((task) => ['completed', 'failed', 'cancelled'].includes(task.status))) {
            return tasks;
          }
          await new Promise((resolve) => setTimeout(resolve, 150));
        }
        throw new Error(`Agency ${agencyId} workflow did not settle within ${timeoutMs}ms`);
      },
      async cancelTask(taskId) {
        await trpcClient.taskRouter.cancelTask.mutate({ id: taskId });
      },
      async close() {
        await orchestrator?.whenDeferredBootstrapComplete().catch(() => undefined);
        await subscriptions?.close().catch(() => undefined);
        await app?.close();
        restoreEnv();
        workspace.cleanup();
      },
    };
  } catch (error) {
    await subscriptions?.close().catch(() => undefined);
    await app?.close().catch(() => undefined);
    restoreEnv();
    workspace.cleanup();
    throw error;
  }
}
