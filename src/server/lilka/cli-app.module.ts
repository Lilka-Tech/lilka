import { access, mkdir } from 'node:fs/promises';
import * as path from 'node:path';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { initializeLilkaDataSource } from '@/server/lilka/bootstrap/initialize-lilka-data-source';
import { localHttpLogRedaction } from '@/server/shared/helpers/local-http-log-redaction';
import { EnvModule } from '@/server/shared/modules/env/env.port';
import { DatabaseReadinessService } from '@/server/shared/modules/runtime/database-readiness.service';
import { resolveLilkaDataDirectory } from '../shared/helpers/lilka-data-directory';
import { GlobalModule } from '../shared/modules/global.module';
import { AcpsModule } from './acps/acps.module';
import { AgencyModule } from './agencies/agencies.module';
import { AgentsModule } from './agents/agents.module';
import { AgentCapabilitiesModule } from './agents/capabilities/agent-capabilities.module';
import { BackgroundsModule } from './backgrounds/backgrounds.module';
import { LilkaBootstrapOrchestrator } from './bootstrap/lilka-bootstrap.orchestrator';
import { PostListenBootstrapRunner } from './bootstrap/post-listen-bootstrap.runner';
import { CommandsModule } from './commands/commands.module';
import { ConnectorsModule } from './connectors/connectors.module';
import { ConversationsModule } from './conversations/conversations.module';
import { ExplorationModule } from './exploration/exploration.module';
import { FilesystemModule } from './filesystem/filesystem.module';
import { FreeSetupModule } from './free-setup/free-setup.module';
import { GoalsModule } from './goals/goals.module';
import { HarnessModule } from './harness/harness.module';
import { HooksModule } from './hooks/hooks.module';
import { IconsModule } from './icons/icons.module';
import { ImprovementsModule } from './improvements/improvements.module';
import { KnowledgeLabsModule } from './knowledge-labs/knowledge-labs.module';
import { LspModule } from './lsp/lsp.module';
import { MarketplaceCatalogModule } from './marketplace-catalog/marketplace-catalog.module';
import { McpsModule } from './mcps/mcps.module';
import { MemoriesModule } from './memories/memories.module';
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
import { TaskCommentsModule } from './task-comments/task-comments.module';
import { TasksModule } from './tasks/tasks.module';
import { TerminalModule } from './terminal/terminal.module';
import { ThemesModule } from './themes/themes.module';
import { ToolsModule } from './tools/tools.module';
import { WorkspaceToolsModule } from './tools/workspace-tools.module';
import { TriggersModule } from './triggers/triggers.module';
import { UsageModule } from './usage/usage.module';
import { UserSettingsModule } from './user-settings/user-settings.module';

const CliOrmModule = TypeOrmModule.forRootAsync({
  dataSourceFactory: initializeLilkaDataSource,
  useFactory: async () => {
    const databasePath = process.env.LILKA_DATABASE_PATH ? path.resolve(process.env.LILKA_DATABASE_PATH) : path.join(resolveLilkaDataDirectory(), 'lilka.db');
    await mkdir(path.dirname(databasePath), { recursive: true });
    const exists = await access(databasePath)
      .then(() => true)
      .catch(() => false);
    return {
      type: 'sqlite' as const,
      database: databasePath,
      enableWAL: true,
      busyTimeout: 5_000,
      synchronize: !exists,
      autoLoadEntities: true,
      logging: false,
    };
  },
});

const CliLogModule = LoggerModule.forRootAsync({
  useFactory: () => ({
    pinoHttp: {
      redact: localHttpLogRedaction,
      level: process.env.LILKA_LOG_LEVEL ?? 'silent',
      autoLogging: false,
      quietReqLogger: true,
      stream: process.stderr,
    },
  }),
});

const CliDomainModules = [
  AcpsModule,
  AgencyModule,
  AgentsModule,
  BackgroundsModule,
  IconsModule,
  ThemesModule,
  CommandsModule,
  ConversationsModule,
  ExplorationModule,
  FilesystemModule,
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
  TaskCommentsModule,
  TasksModule,
  TerminalModule,
  AgentCapabilitiesModule,
  ToolsModule,
  WorkspaceToolsModule,
  TriggersModule,
  UsageModule,
  UserSettingsModule,
  ConnectorsModule,
  FreeSetupModule,
  GoalsModule,
];

/**
 * Pure headless NestJS root module for CLI / non-HTTP execution contexts.
 * Boots Lilka's SQLite database and domain modules via `NestFactory.createApplicationContext`
 * without `TRPCModule`, Fastify, or HTTP-only transport controllers/middlewares.
 */
// nestjs-doctor-ignore-next-line performance/no-orphan-modules
@Module({
  imports: [GlobalModule, EnvModule, CliLogModule, CliOrmModule, ...CliDomainModules],
  providers: [LilkaBootstrapOrchestrator, PostListenBootstrapRunner, DatabaseReadinessService],
})
export class CliAppModule {}
