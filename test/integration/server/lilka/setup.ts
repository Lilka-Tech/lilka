import * as path from 'node:path';
import { Injectable } from '@nestjs/common';

import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { AcpsModule } from '@/server/lilka/acps/acps.module';
import { AgencyModule } from '@/server/lilka/agencies/agencies.module';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { CommandsModule } from '@/server/lilka/commands/commands.module';
import { ModelsModule } from '@/server/lilka/models/models.module';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { ProvidersModule } from '@/server/lilka/providers/providers.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { TasksModule } from '@/server/lilka/tasks/tasks.module';
import { ToolBootstrapService } from '@/server/lilka/tools/outbound/bootstrap/tool-bootstrap.service';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/bootstrap/workspace-tools-permissions.seed';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { TriggersModule } from '@/server/lilka/triggers/triggers.module';
import { ModelPreferenceSeed } from '@/server/lilka/user-settings/outbound/seed/model-preference.seed';
import { UserSettingsModule } from '@/server/lilka/user-settings/user-settings.module';
import { GlobalModule } from '@/server/shared/modules/global.module';

const entitiesPath = path.join(__dirname, '../../../../src/**/*.entity{.ts,.js}');

@Injectable()
class NoOpSeed {
  async onApplicationBootstrap() {}
}

export async function createTestApp(modules: any[] = []) {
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
      TriggersModule,
      LoggerModule.forRoot({
        pinoHttp: { transport: { target: 'pino-pretty', options: { singleLine: true } } },
      }),
      ...modules,
    ],
  });

  try {
    builder.overrideProvider(ProvidersSeed).useClass(NoOpSeed);
  } catch {}
  try {
    builder.overrideProvider(ModelPreferenceSeed).useClass(NoOpSeed);
  } catch {}
  try {
    builder.overrideProvider(ToolBootstrapService).useClass(NoOpSeed);
  } catch {}
  try {
    builder.overrideProvider(WorkspaceToolsPermissionsSeed).useClass(NoOpSeed);
  } catch {}
  try {
    builder.overrideProvider(AgentBindingsMigrationBootstrap).useClass(NoOpSeed);
  } catch {}

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  return { app, moduleRef };
}

import { FilesystemModule } from '@/server/lilka/filesystem/filesystem.module';
import { LspModule } from '@/server/lilka/lsp/lsp.module';
import { McpsModule } from '@/server/lilka/mcps/mcps.module';
import { MemoriesModule } from '@/server/lilka/memories/memories.module';
import { MessagesModule } from '@/server/lilka/messages/messages.module';
import { TerminalModule } from '@/server/lilka/terminal/terminal.module';
import { PluginsModule } from '@/server/lilka/plugins/plugins.module';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';

export const modules = {
  providers: ProvidersModule,
  models: ModelsModule,
  'user-settings': UserSettingsModule,
  agents: AgentsModule,
  acps: AcpsModule,
  commands: CommandsModule,
  steps: StepsModule,
  skills: SkillsModule,
  tools: ToolsModule,
  triggers: TriggersModule,
  agencies: AgencyModule,
  tasks: TasksModule,
  messages: MessagesModule,
  lsp: LspModule,
  mcps: McpsModule,
  memories: MemoriesModule,
  filesystem: FilesystemModule,
  terminal: TerminalModule,
  plugins: PluginsModule,
  projects: ProjectsModule,
};
