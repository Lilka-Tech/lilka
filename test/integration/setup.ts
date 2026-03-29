import * as path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { HelpersModule } from '@/server/common/helpers/helpers.module';
import { BridgeModule } from '@/server/modules/bridge/bridge.module';
import { AgencyModule } from '@/server/modules/agencies/agency.module';
import { AgentsModule } from '@/server/modules/agents/agents.module';
import { CommandsModule } from '@/server/modules/commands/commands.module';
import { ConversationsModule } from '@/server/modules/conversations/conversations.module';
import { ExecutionModule } from '@/server/modules/execution/execution.module';
import { ModelsModule } from '@/server/modules/models/models.module';
import { ProvidersSeed } from '@/server/modules/providers/outbound/seed/provider.seed';
import { ProvidersModule } from '@/server/modules/providers/providers.module';
import { SkillsModule } from '@/server/modules/skills/skills.module';
import { StepsModule } from '@/server/modules/steps/steps.module';
import { TasksModule } from '@/server/modules/tasks/tasks.module';
import { ToolsSeed } from '@/server/modules/tools/outbound/seed/tool.seed';
import { WorkspaceToolsPermissionsSeed } from '@/server/modules/tools/outbound/seed/workspace-tools-permissions.seed';
import { WorkspaceToolsProvider } from '@/server/modules/tools/outbound/ports/tools/workspace-tools.provider';
import { ToolsModule } from '@/server/modules/tools/tools.module';
import { TriggersModule } from '@/server/modules/triggers/triggers.module';
import { ModelPreferenceSeed } from '@/server/modules/user-settings/outbound/seed/model-preference.seed';
import { UserSettingsModule } from '@/server/modules/user-settings/user-settings.module';

const entitiesPath = path.join(__dirname, '../../src/**/*.entity{.ts,.js}');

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
      EventEmitterModule.forRoot(),
      BridgeModule,
      HelpersModule,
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
    builder.overrideProvider(ToolsSeed).useClass(NoOpSeed);
  } catch {}
  try {
    builder.overrideProvider(WorkspaceToolsPermissionsSeed).useClass(NoOpSeed);
  } catch {}
  try {
    builder.overrideProvider(WorkspaceToolsProvider).useClass(NoOpSeed);
  } catch {}

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  return { app, moduleRef };
}

export const modules = {
  conversations: ConversationsModule,
  providers: ProvidersModule,
  models: ModelsModule,
  'user-settings': UserSettingsModule,
  execution: ExecutionModule,
  agents: AgentsModule,
  commands: CommandsModule,
  steps: StepsModule,
  skills: SkillsModule,
  tools: ToolsModule,
  triggers: TriggersModule,
  agencies: AgencyModule,
  tasks: TasksModule,
};

export type { INestApplication };
