import * as path from 'node:path';
import { type INestApplication, Injectable } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { AgencyModule } from '@/server/lilka/agencies/agencies.module';
import { CreateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/create-agency.use-case';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { AppearanceBackgroundsModule } from '@/server/lilka/appearance-backgrounds/appearance-backgrounds.module';
import { CommandsModule } from '@/server/lilka/commands/commands.module';
import { ConversationsModule } from '@/server/lilka/conversations/conversations.module';
import { DatabaseModule } from '@/server/lilka/database/database.module';
import { FilesystemModule } from '@/server/lilka/filesystem/filesystem.module';
import { FilesystemWatcherModule } from '@/server/lilka/filesystem-watcher/filesystem-watcher.module';
import { GitStatusModule } from '@/server/lilka/git-status/git-status.module';
import { MemoriesModule } from '@/server/lilka/memories/memories.module';
import { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { ModelsModule } from '@/server/lilka/models/models.module';
import { OAuthConnectionsModule } from '@/server/lilka/oauth-connections/oauth-connections.module';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { LinkAgencyToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agency-to-project.use-case';
import { LinkAgentToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agent-to-project.use-case';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { ProvidersModule } from '@/server/lilka/providers/providers.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { TasksModule } from '@/server/lilka/tasks/tasks.module';
import { TerminalModule } from '@/server/lilka/terminal/terminal.module';
import { ToolBootstrapService } from '@/server/lilka/tools/outbound/bootstrap/tool-bootstrap.service';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { WorkspaceToolsModule } from '@/server/lilka/tools/workspace-tools.module';
import { ModelPreferenceSeed } from '@/server/lilka/user-settings/outbound/seed/model-preference.seed';
import { DesktopTrpcContext } from '@/server/lilka/user-settings/inbound/middlewares/desktop-trpc.context';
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

export interface CodeE2EContext {
  app: INestApplication;
  baseUrl: string;
  mockAi: MockAiAdapter;
}

export async function createCodeE2EServer(): Promise<CodeE2EContext> {
  const mockAi = new MockAiAdapter();

  const builder = Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot(lilkaSqliteTypeOrmRoot()),
      TRPCModule.forRoot({ context: DesktopTrpcContext }),
      GlobalModule,
      DatabaseModule,
      LoggerModule.forRoot({ pinoHttp: { level: 'silent' } }),
      ProvidersModule,
      ModelsModule,
      UserSettingsModule,
      AppearanceBackgroundsModule,
      AgentsModule,
      ConversationsModule,
      MessagesModule,
      ToolsModule,
      WorkspaceToolsModule,
      SkillsModule,
      CommandsModule,
      StepsModule,
      TasksModule,
      MemoriesModule,
      FilesystemModule,
      FilesystemWatcherModule,
      GitStatusModule,
      TerminalModule,
      OAuthConnectionsModule,
      AgencyModule,
      ProjectsModule,
    ],
  });

  builder.overrideProvider(AiContract).useValue(mockAi);
  builder.overrideProvider(ProvidersSeed).useClass(NoOpSeed);
  builder.overrideProvider(ModelPreferenceSeed).useClass(NoOpSeed);
  builder.overrideProvider(ToolBootstrapService).useClass(NoOpSeed);
  builder.overrideProvider(WorkspaceToolsPermissionsSeed).useClass(NoOpSeed);

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication(new FastifyAdapter());
  const httpAdapter = app.getHttpAdapter();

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
    return clearRuntimeState(app)
      .then(() => {
        res.code(200);
        res.send('ok');
      })
      .catch((error) => {
        res.code(500);
        res.send(error instanceof Error ? error.message : String(error));
      });
  });
  httpAdapter.get('/__e2e/generations', async (_req: any, res: any) => {
    res.code(200);
    res.header('Content-Type', 'application/json');
    res.send(JSON.stringify(mockAi.getGenerationLog()));
  });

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
      res.send(JSON.stringify({ error: err.message }));
    }
  });

  httpAdapter.post('/__e2e/agent/seed', async (req: any, res: any) => {
    const body = JSON.stringify(req.body ?? {});
    try {
      const { name, projectId } = JSON.parse(body) as { name: string; projectId?: string | null };
      const agentId = await seedAgent(app, name, projectId);
      if (projectId) await app.get(LinkAgentToProjectUseCase).execute({ projectId, agentId });
      res.code(200);
      res.header('Content-Type', 'application/json');
      res.send(JSON.stringify({ agentId }));
    } catch (err: any) {
      res.code(500);
      res.send(JSON.stringify({ error: err.message }));
    }
  });

  httpAdapter.post('/__e2e/project/seed', async (req: any, res: any) => {
    const body = JSON.stringify(req.body ?? {});
    try {
      const { name, localFolderPath } = JSON.parse(body) as { name: string; localFolderPath: string };
      const createProject = app.get(CreateProjectUseCase);
      const [project, error] = await createProject.execute({ name, localFolderPath });
      if (error || !project) {
        res.code(500);
        res.send(JSON.stringify({ error: error?.message ?? 'Failed to create project' }));
        return;
      }
      res.code(200);
      res.header('Content-Type', 'application/json');
      res.send(JSON.stringify({ projectId: project.id }));
    } catch (err: any) {
      res.code(500);
      res.send(JSON.stringify({ error: err.message }));
    }
  });

  await app.init();
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return { app, baseUrl, mockAi };
}

export type SeedStepInput = {
  name: string;
  order: number;
  agentName?: string;
  allowedNextStepNames?: string[];
  maxRetries?: number;
};

export type SeedPayload = {
  agencyName: string;
  agents: string[];
  steps: SeedStepInput[];
  projectId?: string | null;
};

export type SeedResult = {
  agencyId: string;
  agentIds: Record<string, string>;
  stepIds: Record<string, string>;
};

// Clears per-run runtime state (tasks, conversations, messages) between tests so
// the DB stays small and Cowork page reloads remain fast. Seeded agencies/agents
// persist. Order respects FK dependencies (children before parents).
async function clearRuntimeState(app: INestApplication): Promise<void> {
  const { DataSource } = await import('typeorm');
  const ds = app.get(DataSource);
  const entities = ['ConversationGenerationRunEntity', 'ConversationCompactionEntity', 'MessageEntity', 'ConversationEntity', 'TaskEntity'];
  for (const name of entities) {
    try {
      await ds.getRepository(name).createQueryBuilder().delete().execute();
    } catch {
      // Entity may not be registered in this test module; ignore.
    }
  }
}

// Ensures a shared e2e provider + model exist (via domain use-cases so entity
// defaults/required fields stay in sync with the schema) and returns the model id.
async function ensureModelId(app: INestApplication): Promise<string> {
  const { DataSource } = await import('typeorm');
  const ds = app.get(DataSource);

  const providerRepo = ds.getRepository('ProviderEntity');
  let provider = await providerRepo.findOne({ where: { name: 'e2e-provider' } });
  if (!provider) {
    provider = (await app.get(CreateProviderUseCase).execute({ name: 'e2e-provider', baseUrl: 'http://mock.local' })) as unknown as { id: string };
  }

  const modelRepo = ds.getRepository('ModelEntity');
  let model = await modelRepo.findOne({ where: { name: 'e2e-model' } });
  if (!model) {
    model = (await app.get(CreateModelUseCase).execute({
      providerId: provider.id,
      name: 'e2e-model',
      supportsStreaming: true,
      supportsTools: true,
    })) as unknown as { id: string };
  }
  return model.id;
}

// Creates (or reuses) a model-backed agent so the Cowork chat can converse with it.
async function seedAgent(app: INestApplication, name: string, projectId?: string | null): Promise<string> {
  const { DataSource } = await import('typeorm');
  const ds = app.get(DataSource);
  const agentRepo = ds.getRepository('AgentEntity');
  const existing = (await agentRepo.find({ where: { name } })).find(
    (agent: { scopeProjectId?: string | null }) => (agent.scopeProjectId ?? null) === (projectId ?? null),
  );
  if (existing) return existing.id;

  const modelId = await ensureModelId(app);
  const agent = (await app.get(CreateAgentUseCase).execute({
    name,
    ...(projectId ? { scopeType: 'project', scopeProjectId: projectId } : {}),
    description: `E2E agent ${name}`,
    systemPrompt: `You are ${name}`,
    modelId,
  })) as unknown as { id: string };
  return agent.id;
}

async function seedAgency(app: INestApplication, seed: SeedPayload): Promise<SeedResult> {
  const { DataSource } = await import('typeorm');
  const ds = app.get(DataSource);

  const agentIds: Record<string, string> = {};
  for (const agentName of seed.agents) agentIds[agentName] = await seedAgent(app, agentName, seed.projectId);

  const createAgency = app.get(CreateAgencyUseCase);
  const agency = await createAgency.execute({
    name: seed.agencyName,
    description: `E2E agency: ${seed.agencyName}`,
    outputFormat: 'md',
  });
  if (seed.projectId) await app.get(LinkAgencyToProjectUseCase).execute({ projectId: seed.projectId, agencyId: agency.id });

  const createStep = app.get(CreateStepUseCase);
  const stepIds: Record<string, string> = {};

  for (const stepInput of seed.steps) {
    const agentId = stepInput.agentName ? agentIds[stepInput.agentName] : undefined;
    const step = await createStep.execute({
      agencyId: agency.id,
      name: stepInput.name,
      agentId,
      maxRetries: stepInput.maxRetries ?? 3,
    });
    stepIds[stepInput.name] = step.id;
  }

  await linkSeedSteps(ds.getRepository('StepEntity'), seed.steps, stepIds);

  const { AgencyFinalStepService } = await import('@/server/lilka/steps/domain/services/agency-final-step.service');
  stepIds.Finalizado = (await app.get(AgencyFinalStepService).ensureFinalStep(agency.id)).id;
  return { agencyId: agency.id, agentIds, stepIds };
}

async function linkSeedSteps(
  stepRepo: { update: (id: string, data: { allowedNextStepIds: string[] }) => Promise<unknown> },
  steps: SeedPayload['steps'],
  stepIds: Record<string, string>,
) {
  for (const [index, step] of steps.entries()) {
    const next = steps[index + 1];
    const names = step.allowedNextStepNames ?? (next ? [next.name] : []);
    const allowedNextStepIds = names.map((name) => stepIds[name]).filter((id): id is string => Boolean(id));
    if (allowedNextStepIds.length) await stepRepo.update(stepIds[step.name], { allowedNextStepIds });
  }
}
