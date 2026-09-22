import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type INestApplication, Injectable } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { DataSource } from 'typeorm';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { QueryAgentsUseCase } from '@/server/lilka/agents/domain/use-cases/query-agents.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { AgentSeed } from '@/server/lilka/agents/outbound/seed/agents.seed';
import { DecisionModelsSeed } from '@/server/lilka/cognitive-runtime/outbound/seed/decision-models.seed';
import { CommandsModule } from '@/server/lilka/commands/commands.module';
import { ConversationsModule } from '@/server/lilka/conversations/conversations.module';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { DatabaseModule } from '@/server/lilka/database/database.module';
import { FilesystemModule } from '@/server/lilka/filesystem/filesystem.module';
import { MemoriesModule } from '@/server/lilka/memories/memories.module';
import { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import { ConversationCompactionEntity } from '@/server/lilka/messages/domain/entities/conversation-compaction.entity';
import { ConversationGenerationRunEntity } from '@/server/lilka/messages/domain/entities/conversation-generation-run.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { ModelsModule } from '@/server/lilka/models/models.module';
import { OAuthConnectionsModule } from '@/server/lilka/oauth-connections/oauth-connections.module';
import { EnsureDefaultProjectUseCase } from '@/server/lilka/projects/domain/use-cases/ensure-default-project.use-case';
import { LinkAgentToProjectUseCase } from '@/server/lilka/projects/domain/use-cases/link-agent-to-project.use-case';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { ProvidersModule } from '@/server/lilka/providers/providers.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { ToolBootstrapService } from '@/server/lilka/tools/outbound/bootstrap/tool-bootstrap.service';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { WorkspaceToolsModule } from '@/server/lilka/tools/workspace-tools.module';
import { ModelPreferenceSeed } from '@/server/lilka/user-settings/outbound/seed/model-preference.seed';
import { UserSettingsModule } from '@/server/lilka/user-settings/user-settings.module';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { lilkaSqliteTypeOrmRoot } from '../../../shared/lilka-sqlite-test-db';
import { seedClosedBrowserAgent } from './closed-runtime-fixture';
import { MockAiAdapter } from './mocks/mock-ai.adapter';

@Injectable()
class NoOpSeed {
  async onApplicationBootstrap() {}
  async runBootstrap() {}
  async runPostListenBootstrap() {}
}

export interface ChatE2EContext {
  app: INestApplication;
  baseUrl: string;
  mockAi: MockAiAdapter;
}

export async function createChatE2EServer(): Promise<ChatE2EContext> {
  const mockAi = new MockAiAdapter();

  const builder = Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot(lilkaSqliteTypeOrmRoot()),
      TRPCModule.forRoot({}),
      GlobalModule,
      DatabaseModule,
      LoggerModule.forRoot({ pinoHttp: { level: 'silent' } }),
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
    ],
  });

  builder.overrideProvider(AiContract).useValue(mockAi);
  builder.overrideProvider(ProvidersSeed).useClass(NoOpSeed);
  builder.overrideProvider(ModelPreferenceSeed).useClass(NoOpSeed);
  builder.overrideProvider(ToolBootstrapService).useClass(NoOpSeed);
  builder.overrideProvider(WorkspaceToolsPermissionsSeed).useClass(NoOpSeed);

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication(new FastifyAdapter());

  // Expose mock control endpoints
  const httpAdapter = app.getHttpAdapter();
  httpAdapter.post('/__e2e/fixtures', async (req: any, res: any) => {
    const body = JSON.stringify(req.body ?? {});
    const { agentName, fixture } = JSON.parse(body);
    mockAi.registerFixture(agentName, fixture);
    res.code(200);
    res.send('ok');
  });
  httpAdapter.post('/__e2e/fixtures/clear', async (_req: any, res: any) => {
    mockAi.clearFixtures();
    return clearConversationState(app)
      .then(() => {
        res.code(200);
        res.send('ok');
      })
      .catch((error) => {
        res.code(500);
        res.send(error instanceof Error ? error.message : String(error));
      });
  });

  await app.init();
  // Production invokes post-listen seeds through the bootstrap orchestrator.
  // This isolated server bypasses that orchestrator, so seed only the catalog
  // entries exercised by the browser contract before configuring the fixture.
  await app.get(EnsureDefaultProjectUseCase).execute();
  await app.get(DecisionModelsSeed).runPostListenBootstrap();
  await app.get(AgentSeed).runPostListenBootstrap();
  await configureDefaultAgentModel(app);
  await seedClosedBrowserAgent(app);
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return { app, baseUrl, mockAi };
}

async function clearConversationState(app: INestApplication): Promise<void> {
  const dataSource = app.get(DataSource);
  await dataSource.createQueryBuilder().delete().from(ConversationGenerationRunEntity).execute();
  await dataSource.createQueryBuilder().delete().from(ConversationCompactionEntity).execute();
  await dataSource.createQueryBuilder().delete().from(MessageEntity).execute();
  await dataSource.createQueryBuilder().delete().from(ConversationEntity).execute();
}

async function configureDefaultAgentModel(app: INestApplication): Promise<void> {
  const provider = await app.get(CreateProviderUseCase).execute({
    name: 'e2e-mock-provider',
    baseUrl: 'http://mock.local',
  });
  const model = await app.get(CreateModelUseCase).execute({
    providerId: provider.id,
    name: 'e2e-mock-model',
    supportsStreaming: true,
    supportsTools: true,
  });
  const agents = await app.get(QueryAgentsUseCase).execute();
  const defaultAgent = agents.find((agent) => agent.name === 'Assistente Geral') ?? agents[0];
  if (defaultAgent) {
    await app.get(UpdateAgentUseCase).execute(defaultAgent.id, { modelId: model.id });
    const db = app.get(DataSource);
    const project = (await db.getRepository('ProjectEntity').find())[0];
    await db.getRepository('ProjectEntity').update(project.id, {
      localFolderPath: mkdtempSync(join(tmpdir(), 'lilka-chat-e2e-')),
    });
    app.get(EnsureDefaultProjectUseCase).execute = async () => (await db.getRepository('ProjectEntity').findOneByOrFail({ id: project.id })) as never;
    await app.get(LinkAgentToProjectUseCase).execute({ projectId: project.id, agentId: defaultAgent.id });
  }
}
