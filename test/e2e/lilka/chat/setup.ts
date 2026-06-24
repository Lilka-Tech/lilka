import * as path from 'node:path';
import { type INestApplication, Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { CommandsModule } from '@/server/lilka/commands/commands.module';
import { ConversationsModule } from '@/server/lilka/conversations/conversations.module';
import { FilesystemModule } from '@/server/lilka/filesystem/filesystem.module';
import { MemoriesModule } from '@/server/lilka/memories/memories.module';
import { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { ModelsModule } from '@/server/lilka/models/models.module';
import { OAuthConnectionsModule } from '@/server/lilka/oauth-connections/oauth-connections.module';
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
import { KnowledgeModule } from '@/server/lilka/knowledge/knowledge.module';
import { PromptsModule } from '@/server/lilka/prompts/prompts.module';
import { PlaygroundModule } from '@/server/lilka/playground/playground.module';
import { MockAiAdapter } from './mocks/mock-ai.adapter';

const entitiesPath = path.join(__dirname, '../../../../src/**/*.entity{.ts,.js}');

@Injectable()
class NoOpSeed {
  async onApplicationBootstrap() {}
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
      TypeOrmModule.forRoot({
        type: 'sqlite',
        database: ':memory:',
        entities: [entitiesPath],
        synchronize: true,
        autoLoadEntities: true,
      }),
      TRPCModule.forRoot({}),
      GlobalModule,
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
      KnowledgeModule,
      PromptsModule,
      PlaygroundModule,
    ],
  });

  builder.overrideProvider(AiContract).useValue(mockAi);
  builder.overrideProvider(ProvidersSeed).useClass(NoOpSeed);
  builder.overrideProvider(ModelPreferenceSeed).useClass(NoOpSeed);
  builder.overrideProvider(ToolBootstrapService).useClass(NoOpSeed);
  builder.overrideProvider(WorkspaceToolsPermissionsSeed).useClass(NoOpSeed);

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();

  // Expose mock control endpoints
  const httpAdapter = app.getHttpAdapter();
  httpAdapter.post('/__e2e/fixtures', (req: any, res: any) => {
    let body = '';
    req.on('data', (chunk: string) => (body += chunk));
    req.on('end', () => {
      const { agentName, fixture } = JSON.parse(body);
      mockAi.registerFixture(agentName, fixture);
      res.statusCode = 200;
      res.end('ok');
    });
  });
  httpAdapter.post('/__e2e/fixtures/clear', (_req: any, res: any) => {
    mockAi.clearFixtures();
    res.statusCode = 200;
    res.end('ok');
  });

  await app.init();
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return { app, baseUrl, mockAi };
}
