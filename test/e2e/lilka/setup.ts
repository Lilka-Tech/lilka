import * as path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { AgencyModule } from '@/server/lilka/agencies/agencies.module';
import { AgentsModule } from '@/server/lilka/agents/agents.module';
import { CommandsModule } from '@/server/lilka/commands/commands.module';
import { ModelsModule } from '@/server/lilka/models/models.module';
import { ProvidersSeed } from '@/server/lilka/providers/outbound/seed/provider.seed';
import { ProvidersModule } from '@/server/lilka/providers/providers.module';
import { SkillsModule } from '@/server/lilka/skills/skills.module';
import { StepsModule } from '@/server/lilka/steps/steps.module';
import { TasksModule } from '@/server/lilka/tasks/tasks.module';
import { WorkspaceToolsProvider } from '@/server/lilka/tools/outbound/registry/tools/lilka-workspace-tools/workspace-tools.provider';
import { ToolsSeed } from '@/server/lilka/tools/outbound/seed/tool.seed';
import { WorkspaceToolsPermissionsSeed } from '@/server/lilka/tools/outbound/seed/workspace-tools-permissions.seed';
import { ToolsModule } from '@/server/lilka/tools/tools.module';
import { TriggersModule } from '@/server/lilka/triggers/triggers.module';
import { ModelPreferenceSeed } from '@/server/lilka/user-settings/outbound/seed/model-preference.seed';
import { UserSettingsModule } from '@/server/lilka/user-settings/user-settings.module';
import { HttpModule } from '@/server/shared/common/http.module';

const entitiesPath = path.join(__dirname, '../../../src/**/*.entity{.ts,.js}');

@Injectable()
class NoOpSeed {
  async onApplicationBootstrap() {}
}

import { TRPCModule } from 'nestjs-trpc';
import { DeferredTrpcLogger } from '@/server/shared/helpers/deferred-trpc-log.helper';

export async function createE2EApp(modules: any[] = []) {
  const builder = Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({
        type: 'sqlite',
        database: ':memory:',
        entities: [entitiesPath],
        synchronize: true,
        autoLoadEntities: true,
      }),
      TRPCModule.forRoot({
        logger: new DeferredTrpcLogger(),
      }),
      EventEmitterModule.forRoot(),
      HttpModule,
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
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return { app, baseUrl, moduleRef };
}

export const e2eModules = {
  providers: ProvidersModule,
  models: ModelsModule,
  'user-settings': UserSettingsModule,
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
