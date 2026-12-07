import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BillingCustomerEntity } from '@/server/api/billing/domain/entities/billing-customer.entity';
import { BillingPlanEntity } from '@/server/api/billing/domain/entities/billing-plan.entity';
import { UsageEventEntity } from '@/server/api/billing/domain/entities/usage-event.entity';
import { BillingRepository } from '@/server/api/billing/domain/repositories/billing.repository';
import { UsageLedgerService } from '@/server/api/billing/domain/services/usage-ledger.service';
import { TypeOrmBillingRepository } from '@/server/api/billing/outbound/adapters/typeorm-billing.repository';
import { createConfiguredSecretVault } from '@/server/api/shared/secrets/secret-vault.factory';
import { SecretVaultPort } from '@/server/api/shared/secrets/secret-vault.service';
import { CloudUsageLedgerContract } from '@/server/apps/coding-agents/cloud/domain/contracts/cloud-usage-ledger.contract';
import {
  CloudArtifactEntity,
  CloudDeploymentEntity,
  CloudDeploymentRevisionEntity,
  CloudRunArtifactEntity,
  CloudRunAttemptEntity,
  CloudRunEntity,
  CloudRunEventEntity,
  CloudRunOutboxEntity,
} from '@/server/apps/coding-agents/cloud/domain/entities/cloud-execution.entity';
import { SecretBindingEntity, SecretMetadataEntity } from '@/server/apps/coding-agents/cloud/domain/entities/secret-metadata.entity';
import { CloudRunBillingService } from '@/server/apps/coding-agents/cloud/domain/services/cloud-run-billing.service';
import { EgressPolicyService } from '@/server/apps/coding-agents/cloud/domain/services/egress-policy.service';
import { CloudPublishedBundleStore } from '@/server/apps/coding-agents/cloud/outbound/cloud-published-bundle.store';
import { CloudUsageLedgerAdapter } from '@/server/apps/coding-agents/cloud/outbound/cloud-usage-ledger.adapter';
import { LocalCloudArtifactStore } from '@/server/apps/coding-agents/cloud/outbound/local-cloud-artifact.store';
import { CloudTaskCommentEntity, CloudTaskEntity } from '@/server/apps/coding-agents/cloud-tasks/domain/entities/cloud-task.entity';
import { CloudTaskProjectionService } from '@/server/apps/coding-agents/cloud-tasks/domain/services/cloud-task-projection.service';
import { FailClosedRunnerArtifactPublisher, RunnerArtifactPublisher } from './domain/runner-artifact.publisher';
import { RunnerExecutionPort } from './domain/runner-execution.port';
import { RunnerJobRepository } from './domain/runner-job.repository';
import { RunnerLoopService } from './domain/runner-loop.service';
import { CloudHarnessContextLoader } from './harness/application/cloud-harness-context.loader';
import { CloudHarnessExecutionService } from './harness/application/cloud-harness-execution.service';
import { CloudHarnessToolRegistry as CloudHarnessBundleToolRegistry } from './harness/application/cloud-harness-tool-registry';
import { CloudHarnessCheckpointEntity } from './harness/domain/entities/cloud-harness-checkpoint.entity';
import { CloudHarnessSessionEntity } from './harness/domain/entities/cloud-harness-session.entity';
import { CloudHarnessCheckpointRepository } from './harness/domain/repositories/cloud-harness-checkpoint.repository';
import { CloudHarnessSessionRepository } from './harness/domain/repositories/cloud-harness-session.repository';
import { CloudHarnessMcpBridge } from './harness/domain/services/cloud-harness-mcp.bridge';
import { CloudHarnessMcpRegistry } from './harness/domain/services/cloud-harness-mcp.registry';
import { CloudHarnessMcpToolAdapterRegistry } from './harness/domain/services/cloud-harness-tool.registry';
import { CloudHarnessProgressPublisher } from './harness/kernel/cloud-harness-progress.publisher';
import { CloudHarnessTraversalService } from './harness/kernel/cloud-harness-traversal.service';
import { TypeOrmCloudHarnessCheckpointRepository } from './harness/outbound/typeorm-cloud-harness-checkpoint.repository';
import { TypeOrmCloudHarnessSessionRepository } from './harness/outbound/typeorm-cloud-harness-session.repository';
import { RunnerHealthController } from './inbound/runner-health.controller';
import { CloudRunBullmqConsumer } from './outbound/cloud-run-bullmq.consumer';
import { LocalRunnerArtifactPublisher } from './outbound/local-runner-artifact.publisher';
import { TypeOrmPortableContextLoader } from './outbound/typeorm-portable-context.loader';
import { TypeOrmRunnerJobRepository } from './outbound/typeorm-runner-job.repository';
import { createRunnerDatabaseOptions } from './runner-database.config';

const RUNNER_ENTITIES = [
  BillingCustomerEntity,
  BillingPlanEntity,
  UsageEventEntity,
  CloudArtifactEntity,
  CloudDeploymentEntity,
  CloudDeploymentRevisionEntity,
  CloudRunEntity,
  CloudRunAttemptEntity,
  CloudRunOutboxEntity,
  CloudRunEventEntity,
  CloudRunArtifactEntity,
  SecretMetadataEntity,
  SecretBindingEntity,
  CloudTaskEntity,
  CloudTaskCommentEntity,
  CloudHarnessSessionEntity,
  CloudHarnessCheckpointEntity,
];

@Module({
  imports: [TypeOrmModule.forRoot(createRunnerDatabaseOptions()), TypeOrmModule.forFeature(RUNNER_ENTITIES)],
  controllers: [RunnerHealthController],
  providers: [
    RunnerLoopService,
    CloudRunBullmqConsumer,
    EgressPolicyService,
    {
      provide: CloudPublishedBundleStore,
      useFactory: () => {
        const root = process.env.CLOUD_ARTIFACT_PATH;
        return root ? new CloudPublishedBundleStore(root) : null;
      },
    },
    TypeOrmPortableContextLoader,
    { provide: SecretVaultPort, useFactory: createConfiguredSecretVault },
    {
      provide: RunnerArtifactPublisher,
      inject: [DataSource],
      useFactory: (database: DataSource) => {
        const root = process.env.CLOUD_ARTIFACT_PATH;
        const encodedKey = process.env.CLOUD_ARTIFACT_SIGNING_KEY;
        if (!root || !encodedKey) return new FailClosedRunnerArtifactPublisher();
        return new LocalRunnerArtifactPublisher(database, new LocalCloudArtifactStore(root, Buffer.from(encodedKey, 'base64')));
      },
    },
    CloudTaskProjectionService,
    UsageLedgerService,
    { provide: BillingRepository, useClass: TypeOrmBillingRepository },
    CloudRunBillingService,
    { provide: CloudUsageLedgerContract, useClass: CloudUsageLedgerAdapter },
    CloudHarnessBundleToolRegistry,
    CloudHarnessContextLoader,
    CloudHarnessMcpRegistry,
    CloudHarnessMcpBridge,
    CloudHarnessMcpToolAdapterRegistry,
    CloudHarnessProgressPublisher,
    CloudHarnessTraversalService,
    {
      provide: CloudHarnessSessionRepository,
      useClass: TypeOrmCloudHarnessSessionRepository,
    },
    {
      provide: CloudHarnessCheckpointRepository,
      useClass: TypeOrmCloudHarnessCheckpointRepository,
    },
    {
      provide: RunnerJobRepository,
      useClass: TypeOrmRunnerJobRepository,
    },
    {
      provide: RunnerExecutionPort,
      useClass: CloudHarnessExecutionService,
    },
  ],
})
export class RunnerModule {}
