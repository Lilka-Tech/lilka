import { Injectable, type Type } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { VideoEditingAgencySeed } from '../agencies/outbound/seed/video-editing-agency.seed';
import { AgentTopologyRemovalMigrationSeed } from '../agents/outbound/seed/agent-topology-removal-migration.seed';
import { AgentSeed } from '../agents/outbound/seed/agents.seed';
import { ExecutionSequenceMigrationSeed } from '../agents/outbound/seed/execution-sequence-migration.seed';
import { VideoEditorAgentSeed } from '../agents/outbound/seed/video-editor-agent.seed';
import { AppearanceIconSeed } from '../appearance-icons/outbound/seed/appearance-icon.seed';
import { AppearanceThemeSeed } from '../appearance-themes/outbound/seed/appearance-theme.seed';
import { DecisionModelsSeed } from '../cognitive-runtime/outbound/seed/decision-models.seed';
import { ExecutionJournalMigrationSeed } from '../execution-traces/outbound/seed/execution-journal-migration.seed';
import { ImprovementProposalSourceMigrationSeed } from '../improvements/outbound/seed/improvement-proposal-source-migration.seed';
import { HistoryCaptureCredentialService } from '../memories/domain/services/history-capture-credential.service';
import { HistoryDeletionWorkerService } from '../memories/domain/services/history-deletion-worker.service';
import { HistoryRetentionService } from '../memories/domain/services/history-retention.service';
import { MemoryStoreLifecycleService } from '../memories/domain/services/memory-store-lifecycle.service';
import { CurationStageSchemaMigrationSeed } from '../memories/outbound/seed/curation-stage-schema-migration.seed';
import { HistoryDeletionSchemaMigrationSeed } from '../memories/outbound/seed/history-deletion-schema-migration.seed';
import { HistorySchemaMigrationSeed } from '../memories/outbound/seed/history-schema-migration.seed';
import { HistorySourceSchemaMigrationSeed } from '../memories/outbound/seed/history-source-schema-migration.seed';
import { HistoryTriggerSchemaMigrationSeed } from '../memories/outbound/seed/history-trigger-schema-migration.seed';
import { HistoryWriteSchemaMigrationSeed } from '../memories/outbound/seed/history-write-schema-migration.seed';
import { MemoryCurationSchemaMigrationSeed } from '../memories/outbound/seed/memory-curation-schema-migration.seed';
import { ConversationGenerationBootstrapService } from '../messages/domain/services/conversation-generation-bootstrap.service';
import { ProjectGitOriginsMigrationSeed } from '../projects/outbound/seed/project-git-origins-migration.seed';
import { ProjectMemoryInjectionSeed } from '../projects/outbound/seed/project-memory-injection.seed';
import { ProjectRtkPreferenceSeed } from '../projects/outbound/seed/project-rtk-preference.seed';
import { ProjectWorkspaceSnapshotMigrationSeed } from '../projects/outbound/seed/project-workspace-snapshot-migration.seed';
import { AgencyGraphMigrationSeed } from '../steps/outbound/seed/agency-graph-migration.seed';
import { TaskCommentExecutionScopeMigrationSeed } from '../task-comments/outbound/seed/task-comment-execution-scope-migration.seed';
import { TaskCommentTypeRemovalMigrationSeed } from '../task-comments/outbound/seed/task-comment-type-removal-migration.seed';
import { TaskBootstrapService } from '../tasks/domain/services/task-bootstrap.service';
import { TaskExecutionRecoveryService } from '../tasks/domain/services/task-execution-recovery.service';
import { TaskArchivedAtMigrationSeed } from '../tasks/outbound/seed/task-archived-at-migration.seed';
import { ModelPreferenceSeed } from '../user-settings/outbound/seed/model-preference.seed';

export interface PostListenBootstrappable {
  runPostListenBootstrap(): Promise<void> | void;
}

const POST_LISTEN_STEPS: Array<{ name: string; token: Type<unknown> }> = [
  { name: 'historySchemaMigration', token: HistorySchemaMigrationSeed },
  { name: 'historyWriteSchemaMigration', token: HistoryWriteSchemaMigrationSeed },
  { name: 'historySourceSchemaMigration', token: HistorySourceSchemaMigrationSeed },
  { name: 'historyDeletionSchemaMigration', token: HistoryDeletionSchemaMigrationSeed },
  { name: 'historyTriggerSchemaMigration', token: HistoryTriggerSchemaMigrationSeed },
  { name: 'curationStageSchemaMigration', token: CurationStageSchemaMigrationSeed },
  { name: 'memoryCurationSchemaMigration', token: MemoryCurationSchemaMigrationSeed },
  { name: 'executionJournalMigration', token: ExecutionJournalMigrationSeed },
  { name: 'agencyGraphMigration', token: AgencyGraphMigrationSeed },
  { name: 'projectWorkspaceSnapshotMigration', token: ProjectWorkspaceSnapshotMigrationSeed },
  { name: 'projectGitOriginsMigration', token: ProjectGitOriginsMigrationSeed },
  { name: 'projectRtkPreference', token: ProjectRtkPreferenceSeed },
  { name: 'projectMemoryInjection', token: ProjectMemoryInjectionSeed },
  { name: 'executionSequenceMigration', token: ExecutionSequenceMigrationSeed },
  { name: 'agentTopologyRemovalMigration', token: AgentTopologyRemovalMigrationSeed },
  { name: 'taskArchivedAtMigration', token: TaskArchivedAtMigrationSeed },
  { name: 'taskCommentTypeRemovalMigration', token: TaskCommentTypeRemovalMigrationSeed },
  { name: 'taskCommentExecutionScopeMigration', token: TaskCommentExecutionScopeMigrationSeed },
  { name: 'improvementProposalSourceMigration', token: ImprovementProposalSourceMigrationSeed },
  { name: 'decisionModels', token: DecisionModelsSeed },
  { name: 'modelPreference', token: ModelPreferenceSeed },
  { name: 'appearanceTheme', token: AppearanceThemeSeed },
  { name: 'appearanceIcon', token: AppearanceIconSeed },
  { name: 'agentSeed', token: AgentSeed },
  { name: 'videoEditorAgent', token: VideoEditorAgentSeed },
  { name: 'videoEditingAgency', token: VideoEditingAgencySeed },
  { name: 'memoryStoreLifecycle', token: MemoryStoreLifecycleService },
  { name: 'historyCaptureCredential', token: HistoryCaptureCredentialService },
  { name: 'historyRetention', token: HistoryRetentionService },
  { name: 'historyDeletionWorker', token: HistoryDeletionWorkerService },
  { name: 'conversationGenerationBootstrap', token: ConversationGenerationBootstrapService },
  { name: 'taskBootstrap', token: TaskBootstrapService },
  { name: 'taskExecutionRecovery', token: TaskExecutionRecoveryService },
];

@Injectable()
export class PostListenBootstrapRunner {
  constructor(private readonly moduleRef: ModuleRef) {}

  async runAll(logStep: (step: string, stepMs: number) => void): Promise<void> {
    for (const { name, token } of POST_LISTEN_STEPS) {
      const t0 = performance.now();
      const instance = this.moduleRef.get(token, { strict: false }) as PostListenBootstrappable;
      await instance.runPostListenBootstrap();
      logStep(name, Math.round(performance.now() - t0));
    }
  }
}
