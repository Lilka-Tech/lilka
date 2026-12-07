import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '@/server/api/auth/auth.module';
import { BillingModule } from '@/server/api/billing/billing.module';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';
import { UsageLedgerService } from '@/server/api/billing/domain/services/usage-ledger.service';
import { ProjectMembershipService } from '@/server/api/projects/domain/services/project-membership.service';
import { ProjectsModule } from '@/server/api/projects/projects.module';
import { SecretVaultJournalEntity } from '@/server/api/shared/secrets/entities/secret-vault-journal.entity';
import { createConfiguredSecretVault } from '@/server/api/shared/secrets/secret-vault.factory';
import { SecretVaultPort, WorkloadSecretBroker } from '@/server/api/shared/secrets/secret-vault.service';
import { SecretVaultJournalService } from '@/server/api/shared/secrets/secret-vault-journal.service';
import { TenancyModule } from '@/server/api/tenancy/tenancy.module';
import { TenantApiKeyEntity } from '@/server/marketplace/marketplace/domain/entities/api-key.entity';
import { ApiKeyService } from '@/server/marketplace/marketplace/domain/services/api-key.service';
import { CloudTasksModule } from '../cloud-tasks/cloud-tasks.module';
import { CloudTaskEntity } from '../cloud-tasks/domain/entities/cloud-task.entity';
import { CloudPublishedBundlePort, CloudRunDispatcher, CloudRunQueuePort, DeploymentRevisionReader, TenantLimitReader } from './domain/cloud-ports';
import { CloudProjectFileStorePort } from './domain/cloud-project-file.port';
import { CloudArtifactDeletionContract } from './domain/contracts/cloud-artifact-deletion.contract';
import { CloudQuotaReservationContract } from './domain/contracts/cloud-commerce.contract';
import { CloudProjectMembershipContract, CloudSharingEntitlementContract } from './domain/contracts/cloud-project-access.contract';
import { CloudStorageLedgerContract } from './domain/contracts/cloud-storage-ledger.contract';
import { CloudUsageLedgerContract } from './domain/contracts/cloud-usage-ledger.contract';
import {
  CloudArtifactEntity,
  CloudDeploymentEntity,
  CloudDeploymentRevisionEntity,
  CloudRunArtifactEntity,
  CloudRunAttemptEntity,
  CloudRunEntity,
  CloudRunEventEntity,
  CloudRunOutboxEntity,
} from './domain/entities/cloud-execution.entity';
import { CloudProjectFileEntity } from './domain/entities/cloud-project-file.entity';
import { CloudAuditEventEntity, CloudCallbackDeliveryEntity, CloudDeadLetterEntity, CloudKillSwitchEntity } from './domain/entities/operations.entity';
import { ProjectSharingStateEntity } from './domain/entities/project-sharing-state.entity';
import { SecretBindingEntity, SecretMetadataEntity } from './domain/entities/secret-metadata.entity';
import { WebhookDeliveryEntity } from './domain/entities/webhook-delivery.entity';
import { WebhookEndpointEntity } from './domain/entities/webhook-endpoint.entity';
import { CloudAppActivationRepository } from './domain/repositories/cloud-app-activation.repository';
import { CloudAppAuditRepository } from './domain/repositories/cloud-app-audit.repository';
import { CloudAppModuleRepository } from './domain/repositories/cloud-app-module.repository';
import { CloudAppRevisionRepository } from './domain/repositories/cloud-app-revision.repository';
import { CloudProjectFileRepository } from './domain/repositories/cloud-project-file.repository';
import { ByokModelService } from './domain/services/byok-model.service';
import { CallbackService } from './domain/services/callback.service';
import { CallbackWorkerService } from './domain/services/callback-worker.service';
import { CloudAppActivationService } from './domain/services/cloud-app-activation.service';
import { CloudAppAuditService } from './domain/services/cloud-app-audit.service';
import { CloudAppModuleService } from './domain/services/cloud-app-module.service';
import { CloudAppPublicationService } from './domain/services/cloud-app-publication.service';
import { CloudAppUsageService } from './domain/services/cloud-app-usage.service';
import { CloudArtifactPublishingService } from './domain/services/cloud-artifact-publishing.service';
import { CloudDataLifecycleService } from './domain/services/cloud-data-lifecycle.service';
import { CloudKillSwitchService } from './domain/services/cloud-kill-switch.service';
import { CloudMaintenanceWorkerService } from './domain/services/cloud-maintenance-worker.service';
import { CloudOperationsService } from './domain/services/cloud-operations.service';
import { CloudProjectFileService, ProjectStorageMeteringPort } from './domain/services/cloud-project-file.service';
import { CloudRunBillingService } from './domain/services/cloud-run-billing.service';
import { EgressPolicyService } from './domain/services/egress-policy.service';
import { PayloadMapperService } from './domain/services/payload-mapper.service';
import { ProjectStorageMeteringService } from './domain/services/project-storage-metering.service';
import { CloudRedactionService } from './domain/services/redaction.service';
import { SecretManagementService } from './domain/services/secret-management.service';
import { WebhookEndpointService } from './domain/services/webhook-endpoint.service';
import { WebhookSecurityService } from './domain/services/webhook-security.service';
import { TypeOrmCloudControlPlaneService } from './domain/typeorm-cloud-control-plane.service';
import { CloudProjectAuditPort } from './domain/use-cases/cloud-project-audit.port';
import { DeleteProjectFilesUseCase } from './domain/use-cases/delete-project-files.use-case';
import { PublishProjectFilesUseCase } from './domain/use-cases/publish-project-files.use-case';
import { PullProjectFilesUseCase } from './domain/use-cases/pull-project-files.use-case';
import { PushProjectFilesUseCase } from './domain/use-cases/push-project-files.use-case';
import { CloudControlPlaneController } from './inbound/cloud-control-plane.controller';
import { CloudOperationsController } from './inbound/cloud-operations.controller';
import { CloudProjectFilesRouter } from './inbound/cloud-project-files.router';
import { CloudSecretsController } from './inbound/cloud-secrets.controller';
import { CloudTaskController } from './inbound/cloud-task.controller';
import { DesktopSessionController } from './inbound/desktop-session.controller';
import { PublicRunsController } from './inbound/public-runs.controller';
import { RestTenantContextService } from './inbound/rest-tenant-context.service';
import { CloudAppRouter } from './inbound/routers/cloud-app.router';
import { WebhookIngressController } from './inbound/webhook-ingress.controller';
import { WebhookManagementController } from './inbound/webhook-management.controller';
import { BullmqCloudRunQueueAdapter } from './outbound/bullmq-cloud-run-queue.adapter';
import { CloudQuotaReservationAdapter } from './outbound/cloud-commerce.adapter';
import { CloudProjectAuditAdapter } from './outbound/cloud-project-audit.adapter';
import { CloudProjectFileStore } from './outbound/cloud-project-file.store';
import { CloudPublishedBundleStore } from './outbound/cloud-published-bundle.store';
import { CloudUsageLedgerAdapter } from './outbound/cloud-usage-ledger.adapter';
import { ConfiguredCloudArtifactDeletionAdapter } from './outbound/configured-cloud-artifact-deletion.adapter';
import { TenantFileVault } from './outbound/tenant-file-vault';
import { TypeOrmCloudAppActivationRepository } from './outbound/typeorm-cloud-app-activation.repository';
import { TypeOrmCloudAppAuditRepository } from './outbound/typeorm-cloud-app-audit.repository';
import { TypeOrmCloudAppModuleRepository } from './outbound/typeorm-cloud-app-module.repository';
import { TypeOrmCloudAppRevisionRepository } from './outbound/typeorm-cloud-app-revision.repository';
import { BillingTenantLimitReader, TypeOrmCloudRunDispatcher, TypeOrmDeploymentRevisionReader } from './outbound/typeorm-cloud-control-plane.adapter';
import { TypeOrmCloudProjectFileRepository } from './outbound/typeorm-cloud-project-file.repository';

@Module({
  imports: [
    AuthModule,
    BillingModule,
    TenancyModule,
    CloudTasksModule,
    ProjectsModule,
    TypeOrmModule.forFeature([
      WebhookEndpointEntity,
      WebhookDeliveryEntity,
      SecretMetadataEntity,
      SecretVaultJournalEntity,
      SecretBindingEntity,
      CloudAuditEventEntity,
      CloudKillSwitchEntity,
      CloudDeadLetterEntity,
      CloudCallbackDeliveryEntity,
      CloudArtifactEntity,
      CloudDeploymentEntity,
      CloudDeploymentRevisionEntity,
      CloudRunEntity,
      CloudRunAttemptEntity,
      CloudRunOutboxEntity,
      CloudRunEventEntity,
      CloudRunArtifactEntity,
      CloudTaskEntity,
      CloudProjectFileEntity,
      TenantApiKeyEntity,
      ProjectSharingStateEntity,
    ]),
  ],
  controllers: [
    DesktopSessionController,
    WebhookIngressController,
    WebhookManagementController,
    CloudControlPlaneController,
    CloudSecretsController,
    CloudTaskController,
    PublicRunsController,
    CloudOperationsController,
  ],
  providers: [
    CloudAppRouter,
    CloudAppPublicationService,
    CloudAppActivationService,
    CloudAppAuditService,
    CloudAppUsageService,
    CloudAppModuleService,
    { provide: CloudAppModuleRepository, useClass: TypeOrmCloudAppModuleRepository },
    { provide: CloudAppAuditRepository, useClass: TypeOrmCloudAppAuditRepository },
    { provide: CloudAppActivationRepository, useClass: TypeOrmCloudAppActivationRepository },
    { provide: CloudAppRevisionRepository, useClass: TypeOrmCloudAppRevisionRepository },
    WebhookSecurityService,
    PayloadMapperService,
    EgressPolicyService,
    CallbackService,
    CallbackWorkerService,
    CloudMaintenanceWorkerService,
    CloudArtifactPublishingService,
    CloudKillSwitchService,
    CloudDataLifecycleService,
    CloudOperationsService,
    CloudRunBillingService,
    CloudRedactionService,
    WorkloadSecretBroker,
    WebhookEndpointService,
    SecretManagementService,
    SecretVaultJournalService,
    ByokModelService,
    RestTenantContextService,
    TypeOrmCloudControlPlaneService,
    { provide: CloudArtifactDeletionContract, useClass: ConfiguredCloudArtifactDeletionAdapter },
    {
      provide: CloudPublishedBundlePort,
      useFactory: () => {
        const root = process.env.CLOUD_ARTIFACT_PATH;
        return root ? new CloudPublishedBundleStore(root, process.env.CLOUD_TENANT_ARTIFACT_PARTITIONS === 'true') : null;
      },
    },
    { provide: CloudUsageLedgerContract, useClass: CloudUsageLedgerAdapter },
    { provide: CloudRunQueuePort, useClass: BullmqCloudRunQueueAdapter },
    { provide: CloudQuotaReservationContract, useClass: CloudQuotaReservationAdapter },
    {
      provide: SecretVaultPort,
      useFactory: () => {
        const encodedKeys = process.env.CLOUD_TENANT_VAULT_KEYS;
        if (encodedKeys === undefined) return createConfiguredSecretVault();
        const root = process.env.CLOUD_VAULT_PATH;
        if (!root) throw new Error('CLOUD_VAULT_PATH is required for tenant vaults');
        let keys: unknown;
        try {
          keys = JSON.parse(encodedKeys);
        } catch {
          throw new Error('Invalid tenant vault key map');
        }
        return new TenantFileVault(root, keys);
      },
    },
    { provide: CloudRunDispatcher, useClass: TypeOrmCloudRunDispatcher },
    { provide: DeploymentRevisionReader, useClass: TypeOrmDeploymentRevisionReader },
    { provide: TenantLimitReader, useClass: BillingTenantLimitReader },
    { provide: CloudProjectMembershipContract, useExisting: ProjectMembershipService },
    { provide: CloudSharingEntitlementContract, useExisting: EntitlementPolicy },
    { provide: CloudStorageLedgerContract, useExisting: UsageLedgerService },
    ApiKeyService,
    CloudProjectFilesRouter,
    CloudProjectFileService,
    ProjectStorageMeteringService,
    PublishProjectFilesUseCase,
    PullProjectFilesUseCase,
    PushProjectFilesUseCase,
    DeleteProjectFilesUseCase,
    { provide: ProjectStorageMeteringPort, useExisting: ProjectStorageMeteringService },
    { provide: CloudProjectFileRepository, useClass: TypeOrmCloudProjectFileRepository },
    { provide: CloudProjectAuditPort, useClass: CloudProjectAuditAdapter },
    {
      provide: CloudProjectFileStorePort,
      useFactory: () => {
        const root = process.env.CLOUD_PROJECT_FILE_PATH ?? process.env.CLOUD_ARTIFACT_PATH;
        return root ? new CloudProjectFileStore(root) : null;
      },
    },
  ],
  exports: [
    WebhookSecurityService,
    PayloadMapperService,
    EgressPolicyService,
    CallbackService,
    CloudRedactionService,
    WorkloadSecretBroker,
    SecretVaultPort,
    CloudRunDispatcher,
    CloudRunBillingService,
    CloudUsageLedgerContract,
    DeploymentRevisionReader,
    TenantLimitReader,
    SecretManagementService,
    SecretVaultJournalService,
    ByokModelService,
  ],
})
export class CloudModule {}
