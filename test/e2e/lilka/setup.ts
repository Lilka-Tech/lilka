import { Injectable } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';

import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { AcpsModule } from '@/server/lilka/acps/acps.module';
import { AgencyModule } from '@/server/lilka/agencies/agencies.module';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { AppearanceIconsModule } from '@/server/lilka/appearance-icons/appearance-icons.module';
import { AppearanceThemesModule } from '@/server/lilka/appearance-themes/appearance-themes.module';
import { CommandsModule } from '@/server/lilka/commands/commands.module';
import { ConversationsModule } from '@/server/lilka/conversations/conversations.module';
import { FilesystemModule } from '@/server/lilka/filesystem/filesystem.module';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { ModelsModule } from '@/server/lilka/models/models.module';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { ProvidersModule } from '@/server/lilka/providers/providers.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { TasksModule } from '@/server/lilka/tasks/tasks.module';
import { ToolBootstrapService } from '@/server/lilka/tools/outbound/bootstrap/tool-bootstrap.service';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { WorkspaceToolsModule } from '@/server/lilka/tools/workspace-tools.module';
import { TriggersModule } from '@/server/lilka/triggers/triggers.module';
import { DesktopTrpcContext } from '@/server/lilka/user-settings/inbound/middlewares/desktop-trpc.context';
import { ModelPreferenceSeed } from '@/server/lilka/user-settings/outbound/seed/model-preference.seed';
import { UserSettingsModule } from '@/server/lilka/user-settings/user-settings.module';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { lilkaSqliteTypeOrmRoot } from '../../shared/lilka-sqlite-test-db';

@Injectable()
class NoOpSeed {
  async onApplicationBootstrap() {}
  async runBootstrap() {}
  async runPostListenBootstrap() {}
}

import { TRPCModule } from 'nestjs-trpc';

type E2EAppOptions = {
  runToolBootstrap?: boolean;
};

export async function createE2EApp(modules: any[] = [], options: E2EAppOptions = {}) {
  const builder = Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot(lilkaSqliteTypeOrmRoot()),
      TRPCModule.forRoot({ context: DesktopTrpcContext }),

      GlobalModule,
      UserSettingsModule,
      ProjectsModule,
      LoggerModule.forRoot({
        pinoHttp: {
          transport: { target: 'pino-pretty', options: { singleLine: true } },
        },
      }),
      ...modules,
    ],
    providers: [DesktopTrpcContext],
  });

  try {
    builder.overrideProvider(ProvidersSeed).useClass(NoOpSeed);
  } catch {}
  try {
    builder.overrideProvider(ModelPreferenceSeed).useClass(NoOpSeed);
  } catch {}

  if (!options.runToolBootstrap) {
    try {
      builder.overrideProvider(ToolBootstrapService).useClass(NoOpSeed);
    } catch {}
    try {
      builder.overrideProvider(WorkspaceToolsPermissionsSeed).useClass(NoOpSeed);
    } catch {}
  }

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  await app.init();
  if (options.runToolBootstrap) {
    await moduleRef.get(ToolBootstrapService).runBootstrap();
  }
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return { app, baseUrl, moduleRef };
}

export const e2eModules = {
  acps: AcpsModule,
  providers: ProvidersModule,
  models: ModelsModule,
  'user-settings': UserSettingsModule,
  agents: AgentsModule,
  commands: CommandsModule,
  steps: StepsModule,
  skills: SkillsModule,
  tools: ToolsModule,
  'workspace-tools': WorkspaceToolsModule,
  triggers: TriggersModule,
  agencies: AgencyModule,
  tasks: TasksModule,
  projects: ProjectsModule,
  conversations: ConversationsModule,
  messages: MessagesModule,
  filesystem: FilesystemModule,
  'appearance-themes': AppearanceThemesModule,
  'appearance-icons': AppearanceIconsModule,
};
