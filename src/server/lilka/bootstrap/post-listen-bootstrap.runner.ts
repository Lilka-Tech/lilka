import { Injectable, type Type } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ExecutionJournalRecoveryService } from '@/server/lilka/messages/journal/application/services/execution-journal-recovery.service';
import { EvalSandboxReaperService } from '../evals/domain/services/eval-sandbox-reaper.service';
import { AppearanceIconSeed } from '../icons/outbound/seed/appearance-icon.seed';
import { HistoryCaptureCredentialService } from '../memories/domain/services/history-capture-credential.service';
import { HistoryDeletionWorkerService } from '../memories/domain/services/history-deletion-worker.service';
import { HistoryRetentionService } from '../memories/domain/services/history-retention.service';
import { MemoryStoreLifecycleService } from '../memories/domain/services/memory-store-lifecycle.service';
import { ConversationGenerationBootstrapService } from '../messages/domain/services/conversation-generation-bootstrap.service';
import { SubagentDeliveryService } from '../messages/domain/services/subagent-delivery.service';
import { TaskBootstrapService } from '../tasks/domain/services/task-bootstrap.service';
import { TaskExecutionRecoveryService } from '../tasks/domain/services/task-execution-recovery.service';
import { AppearanceThemeSeed } from '../themes/outbound/seed/appearance-theme.seed';
import { ModelPreferenceSeed } from '../user-settings/outbound/seed/model-preference.seed';

export interface PostListenBootstrappable {
  runPostListenBootstrap(): Promise<void> | void;
}

const POST_LISTEN_STEPS: Array<{ name: string; token: Type<unknown> }> = [
  { name: 'modelPreference', token: ModelPreferenceSeed },
  { name: 'appearanceTheme', token: AppearanceThemeSeed },
  { name: 'appearanceIcon', token: AppearanceIconSeed },
  { name: 'memoryStoreLifecycle', token: MemoryStoreLifecycleService },
  { name: 'historyCaptureCredential', token: HistoryCaptureCredentialService },
  { name: 'historyRetention', token: HistoryRetentionService },
  { name: 'historyDeletionWorker', token: HistoryDeletionWorkerService },
  { name: 'conversationGenerationBootstrap', token: ConversationGenerationBootstrapService },
  { name: 'subagentReceiptRecovery', token: SubagentDeliveryService },
  { name: 'taskBootstrap', token: TaskBootstrapService },
  { name: 'taskExecutionRecovery', token: TaskExecutionRecoveryService },
  { name: 'evalSandboxReaper', token: EvalSandboxReaperService },
  { name: 'executionJournalRecovery', token: ExecutionJournalRecoveryService },
];

@Injectable()
export class PostListenBootstrapRunner {
  constructor(private readonly moduleRef: ModuleRef) {}

  async runAll(): Promise<void> {
    for (const { token } of POST_LISTEN_STEPS) {
      const instance = this.moduleRef.get(token, { strict: false }) as PostListenBootstrappable;
      await instance.runPostListenBootstrap();
    }
  }
}
