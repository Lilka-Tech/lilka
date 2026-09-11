import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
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
import { PortableExecutionContextLoader, PortableTrustedRunnerExecution } from './domain/portable-runner-execution';
import { FailClosedRunnerArtifactPublisher, RunnerArtifactPublisher } from './domain/runner-artifact.publisher';
import { FailClosedRunnerExecution, RunnerExecutionPort, TrustedSmokeRunnerExecution } from './domain/runner-execution.port';
import { RunnerJobRepository } from './domain/runner-job.repository';
import { RunnerLoopService } from './domain/runner-loop.service';
import { RunnerHealthController } from './inbound/runner-health.controller';
import { LocalRunnerArtifactPublisher } from './outbound/local-runner-artifact.publisher';
import { TypeOrmPortableContextLoader } from './outbound/typeorm-portable-context.loader';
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
];

@Module({
  imports: [TypeOrmModule.forRoot(createRunnerDatabaseOptions()), TypeOrmModule.forFeature(RUNNER_ENTITIES)],
  controllers: [RunnerHealthController],
  providers: [
    RunnerLoopService,
    EgressPolicyService,
    {
      provide: CloudPublishedBundleStore,
      useFactory: () => {
        const root = process.env.CLOUD_ARTIFACT_PATH;
        return root ? new CloudPublishedBundleStore(root) : null;
      },
    },
    TypeOrmPortableContextLoader,
    { provide: PortableExecutionContextLoader, useExisting: TypeOrmPortableContextLoader },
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
    {
      provide: RunnerJobRepository,
      useClass: TypeOrmRunnerJobRepository,
    },
    {
      provide: RunnerExecutionPort,
      inject: [PortableExecutionContextLoader],
      useFactory: (contexts: PortableExecutionContextLoader) => {
        if (process.env.RUNNER_EXECUTION_MODE === 'trusted-smoke') return new TrustedSmokeRunnerExecution();
        if (process.env.RUNNER_EXECUTION_MODE === 'portable-trusted') {
          return new PortableTrustedRunnerExecution(
            contexts,
            parseAllowlist(process.env.RUNNER_TRUSTED_TENANT_IDS),
            parseAllowlist(process.env.RUNNER_TRUSTED_ARTIFACT_DIGESTS),
          );
        }
        return new FailClosedRunnerExecution();
      },
    },
  ],
})
export class RunnerModule {}

function parseAllowlist(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}
