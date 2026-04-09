import * as os from 'node:os';
import * as path from 'node:path';
import { Logger, type LoggerService, Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { HelpersModule } from '@/server/shared/common/helpers/helpers.module';
import { AgencyModule } from './agencies/agency.module';
import { AgentsModule } from './agents/agents.module';
import { ChangesModule } from './changes/changes.module';
import { CommandsModule } from './commands/commands.module';
import { FilesystemModule } from './filesystem/filesystem.module';
import { McpModule } from './mcp/mcp.module';
import { ModelsModule } from './models/models.module';
import { PackagesModule } from './packages/packages.module';
import { ProvidersModule } from './providers/providers.module';
import { SkillsModule } from './skills/skills.module';
import { StepsModule } from './steps/steps.module';
import { TasksModule } from './tasks/tasks.module';
import { ToolsModule } from './tools/tools.module';
import { WorkspaceToolsModule } from './tools/workspace-tools.module';
import { TriggersModule } from './triggers/triggers.module';
import { MarketplaceClientModule } from './marketplace-client/marketplace-client.module';
import { UserProfileModule } from './user-profile/user-profile.module';
import { UserSettingsModule } from './user-settings/user-settings.module';
import { TerminalModule } from './terminal/terminal.module';
import { LspModule } from './lsp/lsp.module';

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
  ChangesModule,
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
  TerminalModule,
  LspModule,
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
