import { Database } from 'bun:sqlite';
import { type INestApplication, Injectable } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { AppRouterHost, TRPCModule } from 'nestjs-trpc';
import { attachLocalSubscriptions } from '@/server/lilka/transport/local-subscriptions';
import { installHttpOwnership } from '@/server/lilka/transport/install-http-ownership';
import { AcpsModule } from '@/server/lilka/acps/acps.module';
import { AgencyModule } from '@/server/lilka/agencies/agencies.module';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { ContextCompressorAgentSeed } from '@/server/lilka/agents/outbound/seed/context-compressor-agent.seed';
import { CommandsModule } from '@/server/lilka/commands/commands.module';
import { ConversationsModule } from '@/server/lilka/conversations/conversations.module';
import { DatabaseModule } from '@/server/lilka/database/database.module';
import { FilesystemModule } from '@/server/lilka/filesystem/filesystem.module';
import { MemoriesModule } from '@/server/lilka/memories/memories.module';
import type { LanguageModel } from 'ai';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { ModelsModule } from '@/server/lilka/models/models.module';
import { OAuthConnectionsModule } from '@/server/lilka/oauth-connections/oauth-connections.module';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { ProvidersModule } from '@/server/lilka/providers/providers.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { TasksModule } from '@/server/lilka/tasks/tasks.module';
import { ToolBootstrapService } from '@/server/lilka/tools/outbound/bootstrap/tool-bootstrap.service';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { WorkspaceToolsModule } from '@/server/lilka/tools/workspace-tools.module';
import { DesktopTrpcContext } from '@/server/lilka/user-settings/inbound/middlewares/desktop-trpc.context';
import { ModelPreferenceSeed } from '@/server/lilka/user-settings/outbound/seed/model-preference.seed';
import { UserSettingsModule } from '@/server/lilka/user-settings/user-settings.module';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { lilkaSqliteTypeOrmRoot } from '../../../shared/lilka-sqlite-test-db';
import { MockAiAdapter } from '../chat/mocks/mock-ai.adapter';

@Injectable()
class NoOpSeed {
  async onApplicationBootstrap() {}
  async runBootstrap() {}
  async runPostListenBootstrap() {}
}

export interface AgencyE2EContext {
  app: INestApplication;
  baseUrl: string;
  mockAi: MockAiAdapter;
}

export async function createAgencyE2EServer(options: { databasePath?: string; nativeModel?: LanguageModel; realAcp?: boolean } = {}): Promise<AgencyE2EContext> {
  const mockAi = new MockAiAdapter();

  const builder = Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({ ...lilkaSqliteTypeOrmRoot(), database: options.databasePath ?? ':memory:' }),
      TRPCModule.forRoot({ context: DesktopTrpcContext }),
      GlobalModule,
      DatabaseModule,
      LoggerModule.forRoot({ pinoHttp: { level: process.env.LILKA_E2E_LOG_LEVEL ?? 'silent' } }),
      ProvidersModule,
      ModelsModule,
      UserSettingsModule,
      AgentsModule,
      ConversationsModule,
      MessagesModule,
      ToolsModule,
      WorkspaceToolsModule,
      SkillsModule,
      CommandsModule,
      StepsModule,
      MemoriesModule,
      FilesystemModule,
      OAuthConnectionsModule,
      AgencyModule,
      AcpsModule,
      TasksModule,
    ],
  });

  if (options.nativeModel) builder.overrideProvider(AiPort).useValue({ getModelInstanceAsync: async () => options.nativeModel });
  else builder.overrideProvider(AiContract).useValue(mockAi);
  if (!options.realAcp) builder.overrideProvider(AcpStreamAdapter).useFactory({
    factory: () => ({
      generateStream: (params: Parameters<AcpStreamAdapter['generateStream']>[0]) =>
        mockAi.generateStream({
          agent: params.agent,
          taskContext: undefined,
          abortSignal: params.abortSignal,
        }),
    }),
  });
  builder.overrideProvider(ProvidersSeed).useClass(NoOpSeed);
  builder.overrideProvider(ModelPreferenceSeed).useClass(NoOpSeed);
  builder.overrideProvider(ToolBootstrapService).useClass(NoOpSeed);
  builder.overrideProvider(WorkspaceToolsPermissionsSeed).useClass(NoOpSeed);

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication(new FastifyAdapter());
  installHttpOwnership(app.getHttpAdapter().getInstance());
  const httpAdapter = app.getHttpAdapter();

  // A separate read connection catches completion hidden inside an uncommitted
  // transaction; querying through the application's connection cannot prove it.
  if (options.databasePath) {
    httpAdapter.get('/__e2e/persisted-task/:id', async (req: any, res: any) => {
      const reader = new Database(options.databasePath!, { readonly: true });
      try {
        res.send(reader.query('SELECT id, status, output, stepExecutions FROM task_entity WHERE id = ?').get(req.params.id));
      } finally {
        reader.close();
      }
    });
  }

  httpAdapter.get('/__e2e/generation-requests', async () => mockAi.getRequestLog());

  // Fixture control endpoints
  httpAdapter.post('/__e2e/fixtures', async (req: any, res: any) => {
    const body = JSON.stringify(req.body ?? {});
    const parsed = JSON.parse(body);
    if (parsed.stepId) {
      mockAi.registerStepFixture(parsed.stepId, parsed.fixture);
    } else if (parsed.sequential) {
      mockAi.registerSequentialFixture(parsed.fixture);
    } else {
      mockAi.registerFixture(parsed.agentName, parsed.fixture);
    }
    res.code(200);
    res.send('ok');
  });

  httpAdapter.post('/__e2e/fixtures/clear', async (_req: any, res: any) => {
    mockAi.clearFixtures();
    res.code(200);
    res.send('ok');
  });

  // Agency seed endpoint — creates provider, model, agents, agency, steps in one call
  httpAdapter.post('/__e2e/agency/seed', async (req: any, res: any) => {
    const body = JSON.stringify(req.body ?? {});
    try {
      const seed = JSON.parse(body) as SeedPayload;
      const result = await seedAgency(app, seed);
      res.code(200);
      res.header('Content-Type', 'application/json');
      res.send(JSON.stringify(result));
    } catch (err: any) {
      res.code(500);
      res.send(JSON.stringify({ error: err.message, stack: err.stack }));
    }
  });

  await app.init();
  const subscriptions = attachLocalSubscriptions(
    app.getHttpServer(),
    app.get(AppRouterHost).appRouter,
    () => app.get(DesktopTrpcContext).create(),
  );
  app.getHttpAdapter().getInstance().addHook('preClose', async () => subscriptions.close());
  await app.get(ContextCompressorAgentSeed).runBootstrap();
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return { app, baseUrl, mockAi };
}

// --- Seed types and logic ---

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

async function seedAgency(app: INestApplication, seed: SeedPayload): Promise<SeedResult> {
  for (const container of seed.steps) {
    const routedBranch = container.parallelChildren?.find((child) => child.allowedNextStepNames?.length);
    if (routedBranch) {
      throw new Error(`Parallel branch "${routedBranch.name}" cannot own workflow routes; its parent owns the continuation.`);
    }
  }

  const { DataSource } = await import('typeorm');
  const ds = app.get(DataSource);

  // Ensure a provider + model exist
  const providerRepo = ds.getRepository('ProviderEntity');
  let provider = await providerRepo.findOne({ where: { name: 'e2e-provider' } });
  if (!provider) {
    provider = await providerRepo.save({ name: 'e2e-provider', type: 'openai', apiKey: 'fake-key', baseUrl: 'https://api.fake.com/v1' });
  }

  const modelRepo = ds.getRepository('ModelEntity');
  let model = await modelRepo.findOne({ where: { name: 'e2e-model' } });
  if (!model) {
    model = await modelRepo.save({ name: 'e2e-model', provider: { id: provider.id } });
  }

  // Create agents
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
            name: 'e2e-acp-provider',
            command: '/usr/bin/true',
            args: ['acp'],
          });
        }
        agent = await agentRepo.save({
          name: agentName,
          description: `E2E ACP agent: ${agentName}`,
          type: 'acp',
          acpProvider: { id: acpProvider.id },
          executionSequence: [{ type: 'acp', id: acpProvider.id }],
          systemPrompt: `You are ${agentName}`,
        });
      } else {
        agent = await agentRepo.save({
          name: agentName,
          description: `E2E agent: ${agentName}`,
          model: { id: model.id },
          executionSequence: [{ type: 'model', id: model.id }],
          systemPrompt: `You are ${agentName}`,
        });
      }
    }
    agentIds[agentName] = agent.id;
  }

  // Create sub-agencies first (so we can reference their IDs)
  const subAgencyResults: Record<string, SeedResult> = {};
  for (const subSeed of seed.subAgencies ?? []) {
    subAgencyResults[subSeed.agencyName] = await seedAgency(app, subSeed);
  }

  // Create agency
  const createAgency = app.get(CreateAgencyUseCase);
  const agency = await createAgency.execute({
    name: seed.agencyName,
    description: seed.agencyDescription ?? `E2E agency: ${seed.agencyName}`,
    outputFormat: 'md',
  });

  // The seed array is transient authoring input; persistence stores only graph routes.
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

  const { AgencyFinalStepService } = await import('@/server/lilka/steps/domain/services/agency-final-step.service');
  const finalStep = await app.get(AgencyFinalStepService).ensureFinalStep(agency.id);
  stepIds.Finalizado = finalStep.id;
  for (const step of seed.steps) {
    if (step.allowedNextStepNames?.includes('Finalizado')) {
      await stepRepo.update(stepIds[step.name], { allowedNextStepIds: step.allowedNextStepNames.map((name) => stepIds[name]) });
    }
  }

  return { agencyId: agency.id, agentIds, stepIds, subAgencies: Object.keys(subAgencyResults).length ? subAgencyResults : undefined };
}
