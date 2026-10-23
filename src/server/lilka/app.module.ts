import { TransportResourceMiddleware } from './transport/transport-resource.middleware';
import { wrapTransportTransformer } from './transport/http-frame-ledger';
import { existsSync, mkdirSync } from 'node:fs';
import * as path from 'node:path';
import { ConsoleLogger, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { compactLogMethod } from '@/server/shared/helpers/compact-log-method.helper';
import { localHttpLogRedaction } from '@/server/shared/helpers/local-http-log-redaction';
import { publicRpcErrorData } from '@/server/shared/helpers/public-rpc-error-data';
import { localizeServerError } from '@/server/shared/i18n/server-messages';
import { EnvModule } from '@/server/shared/modules/env/env.port';
import { DatabaseReadinessService } from '@/server/shared/modules/runtime/database-readiness.service';
import { resolveLilkaDataDirectory } from '../shared/helpers/lilka-data-directory';
import { GlobalModule } from '../shared/modules/global.module';
import { AcpsModule } from './acps/acps.module';
import { AgencyModule } from './agencies/agencies.module';
import { AgencyVersionsModule } from './agency-versions/agency-versions.module';
import { AgentsModule } from './agents/agents.module';
import { initializeLilkaDataSource } from './database/initialize-lilka-data-source';
import { AppearanceBackgroundsModule } from './appearance-backgrounds/appearance-backgrounds.module';
import { AppearanceIconsModule } from './appearance-icons/appearance-icons.module';
import { AppearanceThemesModule } from './appearance-themes/appearance-themes.module';
import { LilkaBootstrapOrchestrator } from './bootstrap/lilka-bootstrap.orchestrator';
import { LilkaDeferredBootstrapLauncher } from './bootstrap/lilka-deferred-bootstrap.launcher';
import { PostListenBootstrapRunner } from './bootstrap/post-listen-bootstrap.runner';
import { CommandsModule } from './commands/commands.module';
import { ConnectorsModule } from './connectors/connectors.module';
import { ConversationTemplatesModule } from './conversation-templates/conversation-templates.module';
import { ConversationsModule } from './conversations/conversations.module';
import { DapModule } from './dap/dap.module';
import { DatabaseModule } from './database/database.module';
import { SqliteQueryIsolationMiddleware } from './database/middlewares/sqlite-query-isolation.middleware';
import { DesktopHealthController } from './desktop-health.controller';
import { ExecutionTracesModule } from './execution-traces/execution-traces.module';
import { FilesystemModule } from './filesystem/filesystem.module';
import { FilesystemWatcherModule } from './filesystem-watcher/filesystem-watcher.module';
import { FreeSetupModule } from './free-setup/free-setup.module';
import { GitStatusModule } from './git-status/git-status.module';
import { HarnessModule } from './harness/harness.module';
import { HooksModule } from './hooks/hooks.module';
import { ImprovementsModule } from './improvements/improvements.module';
import { KnowledgeLabsModule } from './knowledge-labs/knowledge-labs.module';
import { LspModule } from './lsp/lsp.module';
import { MarketplaceCatalogModule } from './marketplace-catalog/marketplace-catalog.module';
import { McpsModule } from './mcps/mcps.module';
import { MemoriesModule } from './memories/memories.module';
import type { PromptDirectiveFileMentionErrorCause } from './messages/domain/services/prompt-directive-resolver.service';
import { MessagesModule } from './messages/messages.module';
import { ModelsModule } from './models/models.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OAuthConnectionsModule } from './oauth-connections/oauth-connections.module';
import { PluginsModule } from './plugins/plugins.module';
import { ProjectsModule } from './projects/projects.module';
import { ProvidersModule } from './providers/providers.module';
import { RecordingsModule } from './recordings/recordings.module';
import { SchedulerModule } from './scheduler/scheduler.module';
import { SecretsModule } from './secrets/secrets.module';
import { SkillsModule } from './skills/skills.module';
import { StepsModule } from './steps/steps.module';
import { TasksModule } from './tasks/tasks.module';
import { TerminalModule } from './terminal/terminal.module';
import { ToolCallPermissionsModule } from './tool-call-permissions/tool-call-permissions.module';
import { ToolsModule } from './tools/tools.module';
import { WorkspaceToolsModule } from './tools/workspace-tools.module';
import { TriggersModule } from './triggers/triggers.module';
import { DesktopTrpcContext } from './user-settings/inbound/middlewares/desktop-trpc.context';
import { UserSettingsModule } from './user-settings/user-settings.module';
import { WorktreesModule } from './worktrees/worktrees.module';

const databasePath = process.env.LILKA_DATABASE_PATH ? path.resolve(process.env.LILKA_DATABASE_PATH) : path.join(resolveLilkaDataDirectory(), 'lilka.db');
mkdirSync(path.dirname(databasePath), { recursive: true });

const OrmModule = TypeOrmModule.forRootAsync({
  dataSourceFactory: initializeLilkaDataSource,
  useFactory: async () => ({
    type: 'sqlite' as const,
    database: databasePath,
    enableWAL: true,
    busyTimeout: 5_000,
    // Synchronize is reserved for a brand-new local database. Existing schemas
    // are upgraded only by versioned, transactional migrations.
    synchronize: !existsSync(databasePath),
    // Every domain module registers its entities through forFeature(). Keeping
    // this enabled avoids filesystem globs that disappear after Bun bundling.
    autoLoadEntities: true,
    logging: false,
  }),
});

const LogModule = LoggerModule.forRoot({
  pinoHttp: {
    redact: localHttpLogRedaction,
    level: process.env.LILKA_LOG_LEVEL ?? 'info',
    autoLogging: process.env.LILKA_COMPACT_LOGS === 'true' ? false : { ignore: (request) => request.url?.startsWith('/health') === true },
    quietReqLogger: process.env.LILKA_COMPACT_LOGS === 'true',
    ...(process.env.LILKA_COMPACT_LOGS === 'true' ? { hooks: { logMethod: compactLogMethod } } : {}),
    ...(process.env.LILKA_COMPACT_LOGS === 'true'
      ? {}
      : {
          transport: {
            target: 'pino-pretty',
            options: { singleLine: true },
          },
        }),
  },
});

const trpcLogger = process.env.LILKA_COMPACT_LOGS === 'true' ? new ConsoleLogger('TRPC', { logLevels: ['error', 'warn'] }) : undefined;

const DomainModules = [
  AcpsModule,
  AgencyModule,
  AgencyVersionsModule,
  AgentsModule,
  AppearanceBackgroundsModule,
  AppearanceIconsModule,
  AppearanceThemesModule,
  CommandsModule,
  ConversationsModule,
  ConversationTemplatesModule,
  FilesystemModule,
  FilesystemWatcherModule,
  GitStatusModule,
  HarnessModule,
  HooksModule,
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
  PluginsModule,
  ProjectsModule,
  ProvidersModule,
  RecordingsModule,
  SchedulerModule,
  SecretsModule,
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
  FreeSetupModule,
  WorktreesModule,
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
      transformer: wrapTransportTransformer(),
      context: DesktopTrpcContext,
      logger: trpcLogger,
      globalMiddlewares: [TransportResourceMiddleware, SqliteQueryIsolationMiddleware],
      errorFormatter({ shape, error }) {
        const promptDirective = toPromptDirectiveError(error.cause);
        const localized = localizeServerError(shape.message);
        return {
          ...shape,
          message: localized.message,
          data: {
            ...publicRpcErrorData(shape.data),
            ...(localized.domainCode ? { domainCode: localized.domainCode } : {}),
            ...(promptDirective ? { promptDirective } : {}),
          },
        };
      },
    }),
    GlobalModule,
    EnvModule,
    LogModule,
    OrmModule,
    DatabaseModule,
    ...DomainModules,
  ],
  controllers: [DesktopHealthController],
  providers: [LilkaBootstrapOrchestrator, LilkaDeferredBootstrapLauncher, PostListenBootstrapRunner, DatabaseReadinessService, TransportResourceMiddleware, SqliteQueryIsolationMiddleware],
})
export class AppModule {}
