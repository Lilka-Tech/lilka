import { existsSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Module } from '@nestjs/common';

import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { EnvModule } from '@/server/shared/modules/env/env.port';
import { GlobalModule } from '../shared/modules/global.module';
import { AcpsModule } from './acps/acps.module';
import { AgencyModule } from './agencies/agencies.module';
import { AgencyVersionsModule } from './agency-versions/agency-versions.module';
import { AgentsModule } from './agents/agents.module';
import { AppearanceIconsModule } from './appearance-icons/appearance-icons.module';
import { AppearanceThemesModule } from './appearance-themes/appearance-themes.module';
import { AppleIntelligenceModule } from './apple-intelligence/apple-intelligence.module';
import { LilkaBootstrapOrchestrator } from './bootstrap/lilka-bootstrap.orchestrator';
import { BrowseSessionsModule } from './browse-sessions/browse-sessions.module';
import { ChangeScopesModule } from './change-scopes/change-scopes.module';
import { CommandsModule } from './commands/commands.module';
import { ConnectorsModule } from './connectors/connectors.module';
import { ConversationChangesModule } from './conversation-changes/conversation-changes.module';
import { ConversationTemplatesModule } from './conversation-templates/conversation-templates.module';
import { ConversationsModule } from './conversations/conversations.module';
import { DapModule } from './dap/dap.module';
import { ExecutionTracesModule } from './execution-traces/execution-traces.module';
import { FilesystemModule } from './filesystem/filesystem.module';
import { FilesystemWatcherModule } from './filesystem-watcher/filesystem-watcher.module';
import { GitStatusModule } from './git-status/git-status.module';
import { HarnessModule } from './harness/harness.module';
import { ImprovementsModule } from './improvements/improvements.module';
import { KnowledgeLabsModule } from './knowledge-labs/knowledge-labs.module';
import { LspModule } from './lsp/lsp.module';
import { McpsModule } from './mcps/mcps.module';
import { MarketplaceCatalogModule } from './marketplace-catalog/marketplace-catalog.module';
import { MemoriesModule } from './memories/memories.module';
import type { PromptDirectiveFileMentionErrorCause } from './messages/domain/services/prompt-directive-resolver.service';
import { MessagesModule } from './messages/messages.module';
import { ModelsModule } from './models/models.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OAuthConnectionsModule } from './oauth-connections/oauth-connections.module';
import { ProjectSyncNotifierModule } from './projects/project-sync-notifier.module';
import { ProjectsModule } from './projects/projects.module';
import { ProvidersModule } from './providers/providers.module';
import { RecordingsModule } from './recordings/recordings.module';
import { SchedulerModule } from './scheduler/scheduler.module';
import { SkillsModule } from './skills/skills.module';
import { StepsModule } from './steps/steps.module';
import { TasksModule } from './tasks/tasks.module';
import { TerminalModule } from './terminal/terminal.module';
import { TigModule } from './tig/tig.module';
import { ToolCallPermissionsModule } from './tool-call-permissions/tool-call-permissions.module';
import { ToolsModule } from './tools/tools.module';
import { WorkspaceToolsModule } from './tools/workspace-tools.module';
import { TriggersModule } from './triggers/triggers.module';
import { UserSettingsModule } from './user-settings/user-settings.module';

const databasePath = process.env.LILKA_DATABASE_PATH ? path.resolve(process.env.LILKA_DATABASE_PATH) : path.join(os.homedir(), '.lilka', 'lilka.db');

const OrmModule = TypeOrmModule.forRootAsync({
  useFactory: async () => ({
    type: 'sqlite' as const,
    database: databasePath,
    entities: [path.join(__dirname, '**/*.entity{.ts,.js}')],
    // Synchronize is reserved for a brand-new local database. Existing schemas
    // are upgraded only by versioned, transactional migrations.
    synchronize: !existsSync(databasePath),
    autoLoadEntities: true,
    logging: false,
  }),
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
  AcpsModule,
  AgencyModule,
  AgencyVersionsModule,
  AgentsModule,
  AppearanceIconsModule,
  AppearanceThemesModule,
  BrowseSessionsModule,
  CommandsModule,
  ConversationsModule,
  ConversationTemplatesModule,
  FilesystemModule,
  FilesystemWatcherModule,
  GitStatusModule,
  HarnessModule,
  MarketplaceCatalogModule,
  ImprovementsModule,
  KnowledgeLabsModule,
  LspModule,
  McpsModule,
  MemoriesModule,
  MessagesModule,
  ModelsModule,
  NotificationsModule,
  OAuthConnectionsModule,
  ProjectSyncNotifierModule,
  ProjectsModule,
  ProvidersModule,
  RecordingsModule,
  SchedulerModule,
  SkillsModule,
  StepsModule,
  TasksModule,
  TerminalModule,
  ToolCallPermissionsModule,
  ToolsModule,
  WorkspaceToolsModule,
  TriggersModule,
  UserSettingsModule,
  DapModule,
  ExecutionTracesModule,
  ConnectorsModule,
  ConversationChangesModule,
  AppleIntelligenceModule,
  ChangeScopesModule,
  TigModule,
];

function toPromptDirectiveError(cause: unknown): PromptDirectiveFileMentionErrorCause | null {
  if (!cause || typeof cause !== 'object') return null;
  const candidate = cause as Partial<PromptDirectiveFileMentionErrorCause>;
  if (candidate.promptDirectiveError !== true || typeof candidate.code !== 'string' || typeof candidate.displayMessage !== 'string') return null;
  return {
    promptDirectiveError: true,
    code: candidate.code,
    displayMessage: candidate.displayMessage,
  } as PromptDirectiveFileMentionErrorCause;
}

@Module({
  imports: [
    TRPCModule.forRoot({
      errorFormatter({ shape, error }) {
        const promptDirective = toPromptDirectiveError(error.cause);
        return {
          ...shape,
          data: {
            ...shape.data,
            ...(promptDirective ? { promptDirective } : {}),
          },
        };
      },
    }),
    GlobalModule,
    EnvModule,
    LogModule,
    OrmModule,
    ...DomainModules,
  ],
  providers: [LilkaBootstrapOrchestrator],
})
export class AppModule {}
