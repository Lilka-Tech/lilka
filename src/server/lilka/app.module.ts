import * as os from 'node:os';
import * as path from 'node:path';
import { Module } from '@nestjs/common';

import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { EnvModule } from '@/server/shared/modules/env/env.port';
import { GlobalModule } from '../shared/modules/global.module';
import { AgencyModule } from './agencies/agencies.module';
import { AgencyVersionsModule } from './agency-versions/agency-versions.module';
import { AgentsModule } from './agents/agents.module';
import { AppearanceIconsModule } from './appearance-icons/appearance-icons.module';
import { AppearanceThemesModule } from './appearance-themes/appearance-themes.module';
import { BillingModule } from './billing/billing.module';
import { CommandsModule } from './commands/commands.module';
import { ConversationsModule } from './conversations/conversations.module';
import { FilesystemModule } from './filesystem/filesystem.module';
import { FilesystemVersioningModule } from './filesystem-versioning/filesystem-versioning.module';
import { FilesystemWatcherModule } from './filesystem-watcher/filesystem-watcher.module';
import { GitStatusModule } from './git-status/git-status.module';
import { MarketplaceProxyModule } from './marketplace-proxy/marketplace-proxy.module';
import { McpsModule } from './mcps/mcps.module';
import { MessagesModule } from './messages/messages.module';
import { ModelsModule } from './models/models.module';
import { PackagesModule } from './packages/packages.module';
import { ProjectsModule } from './projects/projects.module';
import { ProvidersModule } from './providers/providers.module';
import { RemoteAccessModule } from './remote-access/remote-access.module';
import { SkillsModule } from './skills/skills.module';
import { StepsModule } from './steps/steps.module';
import { TasksModule } from './tasks/tasks.module';
import { TerminalModule } from './terminal/terminal.module';
import { ToolCallPermissionsModule } from './tool-call-permissions/tool-call-permissions.module';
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
  AppearanceIconsModule,
  AppearanceThemesModule,
  BillingModule,
  CommandsModule,
  ConversationsModule,
  FilesystemModule,
  FilesystemVersioningModule,
  FilesystemWatcherModule,
  GitStatusModule,
  MarketplaceProxyModule,
  McpsModule,
  MessagesModule,
  ModelsModule,
  PackagesModule,
  ProjectsModule,
  ProvidersModule,
  RemoteAccessModule,
  SkillsModule,
  StepsModule,
  TasksModule,
  TerminalModule,
  ToolCallPermissionsModule,
  ToolsModule,
  WorkspaceToolsModule,
  TriggersModule,
  UserProfileModule,
  UserSettingsModule,
];

@Module({
  imports: [TRPCModule.forRoot({}), GlobalModule, EnvModule, LogModule, OrmModule, ...DomainModules],
})
export class AppModule {}
