import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BillingModule } from '@/server/api/billing/billing.module';
import { CloudRunBillingService } from '@/server/api/cloud/domain/services/cloud-run-billing.service';
import {
  CloudArtifactEntity,
  CloudDeploymentEntity,
  CloudDeploymentRevisionEntity,
  CloudRunArtifactEntity,
  CloudRunAttemptEntity,
  CloudRunEntity,
  CloudRunEventEntity,
  CloudRunOutboxEntity,
} from '@/server/api/cloud/domain/entities/cloud-execution.entity';
import { SecretBindingEntity, SecretMetadataEntity } from '@/server/api/cloud/domain/entities/secret-metadata.entity';
import { EgressPolicyService } from '@/server/api/cloud/domain/services/egress-policy.service';
import { createConfiguredSecretVault } from '@/server/api/cloud/domain/services/secret-vault.factory';
import { SecretVaultPort } from '@/server/api/cloud/domain/services/secret-vault.service';
import { LocalCloudArtifactStore } from '@/server/api/cloud/outbound/local-cloud-artifact.store';
import { CloudPublishedBundleStore } from '@/server/api/cloud/outbound/cloud-published-bundle.store';
import { CloudTaskCommentEntity, CloudTaskEntity } from '@/server/api/cloud-tasks/domain/entities/cloud-task.entity';
import { CloudTaskProjectionService } from '@/server/api/cloud-tasks/domain/services/cloud-task-projection.service';
import { CloudHarnessExecutionService } from './harness/application/cloud-harness-execution.service';
import { CloudHarnessContextLoader } from './harness/application/cloud-harness-context.loader';
import { CloudHarnessToolRegistry as CloudHarnessBundleToolRegistry } from './harness/application/cloud-harness-tool-registry';
import { CloudHarnessCheckpointEntity } from './harness/domain/entities/cloud-harness-checkpoint.entity';
import { CloudHarnessSessionEntity } from './harness/domain/entities/cloud-harness-session.entity';
import { CloudHarnessCheckpointRepository } from './harness/domain/repositories/cloud-harness-checkpoint.repository';
import { CloudHarnessSessionRepository } from './harness/domain/repositories/cloud-harness-session.repository';
import { CloudHarnessMcpBridge } from './harness/domain/services/cloud-harness-mcp.bridge';
import { CloudHarnessMcpRegistry } from './harness/domain/services/cloud-harness-mcp.registry';
import { CloudHarnessMcpToolAdapterRegistry } from './harness/domain/services/cloud-harness-tool.registry';
import { CloudHarnessRuntimeService } from './harness/domain/services/cloud-harness-runtime.service';
import { CloudHarnessProgressPublisher } from './harness/kernel/cloud-harness-progress.publisher';
import { CloudHarnessTraversalService } from './harness/kernel/cloud-harness-traversal.service';
import { TypeOrmCloudHarnessCheckpointRepository } from './harness/outbound/typeorm-cloud-harness-checkpoint.repository';
import { TypeOrmCloudHarnessSessionRepository } from './harness/outbound/typeorm-cloud-harness-session.repository';
import { FailClosedRunnerArtifactPublisher, RunnerArtifactPublisher } from './domain/runner-artifact.publisher';
import { RunnerExecutionPort } from './domain/runner-execution.port';
import { RunnerJobRepository } from './domain/runner-job.repository';
import { RunnerLoopService } from './domain/runner-loop.service';
import { RunnerHealthController } from './inbound/runner-health.controller';
import { LocalRunnerArtifactPublisher } from './outbound/local-runner-artifact.publisher';
import { TypeOrmPortableContextLoader } from './outbound/typeorm-portable-context.loader';
import { CloudRunBullmqConsumer } from './outbound/cloud-run-bullmq.consumer';
import { TypeOrmRunnerJobRepository } from './outbound/typeorm-runner-job.repository';
import { createRunnerDatabaseOptions } from './runner-database.config';

const RUNNER_ENTITIES = [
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
  imports: [BillingModule, TypeOrmModule.forRoot(createRunnerDatabaseOptions()), TypeOrmModule.forFeature(RUNNER_ENTITIES)],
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
    CloudRunBillingService,
    CloudHarnessBundleToolRegistry,
    CloudHarnessContextLoader,
    CloudHarnessMcpRegistry,
    CloudHarnessMcpBridge,
    CloudHarnessMcpToolAdapterRegistry,
    CloudHarnessProgressPublisher,
    CloudHarnessTraversalService,
    CloudHarnessRuntimeService,
    { provide: CloudHarnessSessionRepository, useClass: TypeOrmCloudHarnessSessionRepository },
    { provide: CloudHarnessCheckpointRepository, useClass: TypeOrmCloudHarnessCheckpointRepository },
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
