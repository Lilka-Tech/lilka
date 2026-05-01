import * as os from 'node:os';
import * as path from 'node:path';
import { Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { HttpModule } from '@/server/shared/common/http.module';
import { DeferredTrpcLogger } from '@/server/shared/helpers/deferred-trpc-log.helper';
import { EnvModule } from '@/server/shared/infrastructure/env/env.module';
import { AgencyModule } from './agencies/agencies.module';
import { AgencyVersionsModule } from './agency-versions/agency-versions.module';
import { AgentsModule } from './agents/agents.module';
import { AppearanceModule } from './appearance/appearance.module';
import { AttachmentsModule } from './attachments/attachments.module';
import { BillingModule } from './billing/billing.module';
import { CommandsModule } from './commands/commands.module';
import { ConversationsModule } from './conversations/conversations.module';
import { CoworkModule } from './cowork/cowork.module';
import { FilesystemModule } from './filesystem/filesystem.module';
import { GitStatusModule } from './git-status/git-status.module';
import { MarketplaceProxyModule } from './marketplace-proxy/marketplace-proxy.module';
import { McpModule } from './mcp/mcp.module';
import { MessagesModule } from './messages/messages.module';
import { ModelsModule } from './models/models.module';
import { PackagesModule } from './packages/packages.module';
import { ProvidersModule } from './providers/providers.module';
import { SkillsModule } from './skills/skills.module';
import { StepsModule } from './steps/steps.module';
import { TasksModule } from './tasks/tasks.module';
import { TerminalModule } from './terminal/terminal.module';
import { ToolsModule } from './tools/tools.module';
import { WorkspaceToolsModule } from './tools/workspace-tools.module';
import { TriggersModule } from './triggers/triggers.module';
import { UserProfileModule } from './user-profile/user-profile.module';
import { UserSettingsModule } from './user-settings/user-settings.module';

const OrmModule = TypeOrmModule.forRoot({
  type: 'sqlite',
  database: path.join(os.homedir(), '.lilka', 'lilka.db'),
  entities: [path.join(__dirname, '**/*.entity{.ts,.js}')],
  synchronize: false,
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
  AgencyVersionsModule,
  AgentsModule,
  AppearanceModule,
  AttachmentsModule,
  BillingModule,
  CommandsModule,
  ConversationsModule,
  CoworkModule,
  FilesystemModule,
  GitStatusModule,
  MarketplaceProxyModule,
  McpModule,
  MessagesModule,
  ModelsModule,
  PackagesModule,
  ProvidersModule,
  SkillsModule,
  StepsModule,
  TasksModule,
  TerminalModule,
  ToolsModule,
  WorkspaceToolsModule,
  TriggersModule,
  UserProfileModule,
  UserSettingsModule,
];

@Module({
  imports: [
    TRPCModule.forRoot({
      logger: new DeferredTrpcLogger(),
    }),
    EventEmitterModule.forRoot(),
    EnvModule,
    HttpModule,
    LogModule,
    OrmModule,
    ...DomainModules,
  ],
})
export class AppModule {}
