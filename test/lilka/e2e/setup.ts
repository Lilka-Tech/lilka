import * as path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { HelpersModule } from '@/server/shared/common/helpers/helpers.module';
import { AgencyModule } from '@/server/modules/lilka/agencies/agency.module';
import { AgentsModule } from '@/server/modules/lilka/agents/agents.module';
import { CommandsModule } from '@/server/modules/lilka/commands/commands.module';
import { ModelsModule } from '@/server/modules/lilka/models/models.module';
import { ProvidersSeed } from '@/server/modules/lilka/providers/outbound/seed/provider.seed';
import { ProvidersModule } from '@/server/modules/lilka/providers/providers.module';
import { SkillsModule } from '@/server/modules/lilka/skills/skills.module';
import { StepsModule } from '@/server/modules/lilka/steps/steps.module';
import { TasksModule } from '@/server/modules/lilka/tasks/tasks.module';
import { ToolsSeed } from '@/server/modules/lilka/tools/outbound/seed/tool.seed';
import { ToolsModule } from '@/server/modules/lilka/tools/tools.module';
import { TriggersModule } from '@/server/modules/lilka/triggers/triggers.module';
import { ModelPreferenceSeed } from '@/server/modules/lilka/user-settings/outbound/seed/model-preference.seed';
import { UserSettingsModule } from '@/server/modules/lilka/user-settings/user-settings.module';

const entitiesPath = path.join(__dirname, '../../src/**/*.entity{.ts,.js}');

@Injectable()
class NoOpSeed {
  async onApplicationBootstrap() {}
}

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
      EventEmitterModule.forRoot(),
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
