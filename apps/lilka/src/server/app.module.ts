import * as os from 'node:os';
import * as path from 'node:path';
import { Logger, type LoggerService, Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { HelpersModule } from './common/helpers/helpers.module';
import { AgencyModule } from './modules/agencies/agency.module';
import { AgentsModule } from './modules/agents/agents.module';
import { CommandsModule } from './modules/commands/commands.module';
import { FilesystemModule } from './modules/filesystem/filesystem.module';
import { McpModule } from './modules/mcp/mcp.module';
import { ModelsModule } from './modules/models/models.module';
import { PackagesModule } from './modules/packages/packages.module';
import { ProvidersModule } from './modules/providers/providers.module';
import { SkillsModule } from './modules/skills/skills.module';
import { StepsModule } from './modules/steps/steps.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { ToolsModule } from './modules/tools/tools.module';
import { WorkspaceToolsModule } from './modules/tools/workspace-tools.module';
import { TriggersModule } from './modules/triggers/triggers.module';
import { MarketplaceClientModule } from './modules/marketplace-client/marketplace-client.module';
import { UserProfileModule } from './modules/user-profile/user-profile.module';
import { UserSettingsModule } from './modules/user-settings/user-settings.module';

const OrmModule = TypeOrmModule.forRoot({
  type: 'sqlite',
  database: path.join(os.homedir(), '.lilka', 'lilka.db'),
  entities: [path.join(__dirname, '**/*.entity{.ts,.js}')],
  synchronize: true,
  autoLoadEntities: true,
  logging: false,
});

const LogModule = LoggerModule.forRoot({
  pinoHttp: {
    transport: {
      target: 'pino-pretty',
      options: {
        singleLine: true,
      },
    },
  },
});

const DomainModules = [
  AgencyModule,
  AgentsModule,
  FilesystemModule,
  CommandsModule,
  McpModule,
  ModelsModule,
  PackagesModule,
  ProvidersModule,
  SkillsModule,
  StepsModule,
  TasksModule,
  ToolsModule,
  WorkspaceToolsModule,
  TriggersModule,
  MarketplaceClientModule,
  UserProfileModule,
  UserSettingsModule,
];

class DeferredTrpcLogger implements LoggerService {
  log(message: string) {
    Logger.log(message, 'TRPCModule');
  }
  error(message: string, trace?: string) {
    Logger.error(message, trace, 'TRPCModule');
  }
  warn(message: string) {
    Logger.warn(message, 'TRPCModule');
  }
  debug(message: string) {
    Logger.debug(message, 'TRPCModule');
  }
  verbose(message: string) {
    Logger.verbose(message, 'TRPCModule');
  }
}

@Module({
  imports: [
    TRPCModule.forRoot({
      logger: new DeferredTrpcLogger(),
    }),
    EventEmitterModule.forRoot(),
    HelpersModule,
    LogModule,
    OrmModule,
    ...DomainModules,
  ],
})
export class AppModule {}
