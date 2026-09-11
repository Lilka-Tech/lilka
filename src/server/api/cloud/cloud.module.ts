import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { CloudTasksModule } from '../cloud-tasks/cloud-tasks.module';
import { CloudTaskEntity } from '../cloud-tasks/domain/entities/cloud-task.entity';
import { MarketplaceModule } from '../marketplace/marketplace.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import { CloudPublishedBundlePort, CloudRunDispatcher, CloudRunQueuePort, DeploymentRevisionReader, TenantLimitReader } from './domain/cloud-ports';
import { CloudArtifactDeletionContract } from './domain/contracts/cloud-artifact-deletion.contract';
import { CloudMarketplaceAccessContract, CloudQuotaReservationContract } from './domain/contracts/cloud-commerce.contract';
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
import { CloudAuditEventEntity, CloudCallbackDeliveryEntity, CloudDeadLetterEntity, CloudKillSwitchEntity } from './domain/entities/operations.entity';
import { SecretBindingEntity, SecretMetadataEntity } from './domain/entities/secret-metadata.entity';
import { WebhookDeliveryEntity } from './domain/entities/webhook-delivery.entity';
import { WebhookEndpointEntity } from './domain/entities/webhook-endpoint.entity';
import { ByokModelService } from './domain/services/byok-model.service';
import { CallbackService } from './domain/services/callback.service';
import { CallbackWorkerService } from './domain/services/callback-worker.service';
import { CloudArtifactPublishingService } from './domain/services/cloud-artifact-publishing.service';
import { CloudDataLifecycleService } from './domain/services/cloud-data-lifecycle.service';
import { CloudKillSwitchService } from './domain/services/cloud-kill-switch.service';
import { CloudMaintenanceWorkerService } from './domain/services/cloud-maintenance-worker.service';
import { CloudOperationsService } from './domain/services/cloud-operations.service';
import { CloudRunBillingService } from './domain/services/cloud-run-billing.service';
import { EgressPolicyService } from './domain/services/egress-policy.service';
import { PayloadMapperService } from './domain/services/payload-mapper.service';
import { CloudRedactionService } from './domain/services/redaction.service';
import { SecretManagementService } from './domain/services/secret-management.service';
import { createConfiguredSecretVault } from './domain/services/secret-vault.factory';
import { SecretVaultPort, WorkloadSecretBroker } from './domain/services/secret-vault.service';
import { WebhookEndpointService } from './domain/services/webhook-endpoint.service';
import { WebhookSecurityService } from './domain/services/webhook-security.service';
import { TypeOrmCloudControlPlaneService } from './domain/typeorm-cloud-control-plane.service';
import { CloudControlPlaneController } from './inbound/cloud-control-plane.controller';
import { CloudOperationsController } from './inbound/cloud-operations.controller';
import { CloudTaskController } from './inbound/cloud-task.controller';
import { PublicRunsController } from './inbound/public-runs.controller';
import { RestTenantContextService } from './inbound/rest-tenant-context.service';
import { WebhookIngressController } from './inbound/webhook-ingress.controller';
import { WebhookManagementController } from './inbound/webhook-management.controller';
import { BullmqCloudRunQueueAdapter } from './outbound/bullmq-cloud-run-queue.adapter';
import { CloudMarketplaceAccessAdapter, CloudQuotaReservationAdapter } from './outbound/cloud-commerce.adapter';
import { CloudPublishedBundleStore } from './outbound/cloud-published-bundle.store';
import { CloudUsageLedgerAdapter } from './outbound/cloud-usage-ledger.adapter';
import { ConfiguredCloudArtifactDeletionAdapter } from './outbound/configured-cloud-artifact-deletion.adapter';
import { BillingTenantLimitReader, TypeOrmCloudRunDispatcher, TypeOrmDeploymentRevisionReader } from './outbound/typeorm-cloud-control-plane.adapter';

@Module({
  imports: [
    AuthModule,
    BillingModule,
    TenancyModule,
    MarketplaceModule,
    CloudTasksModule,
    TypeOrmModule.forFeature([
      WebhookEndpointEntity,
      WebhookDeliveryEntity,
      SecretMetadataEntity,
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
    ]),
  ],
  controllers: [
    WebhookIngressController,
    WebhookManagementController,
    CloudControlPlaneController,
    CloudTaskController,
    PublicRunsController,
    CloudOperationsController,
  ],
  providers: [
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
    ByokModelService,
    RestTenantContextService,
    TypeOrmCloudControlPlaneService,
    { provide: CloudArtifactDeletionContract, useClass: ConfiguredCloudArtifactDeletionAdapter },
    {
      provide: CloudPublishedBundlePort,
      useFactory: () => {
        const root = process.env.CLOUD_ARTIFACT_PATH;
        return root ? new CloudPublishedBundleStore(root) : null;
      },
    },
    { provide: CloudUsageLedgerContract, useClass: CloudUsageLedgerAdapter },
    { provide: CloudRunQueuePort, useClass: BullmqCloudRunQueueAdapter },
    { provide: CloudMarketplaceAccessContract, useClass: CloudMarketplaceAccessAdapter },
    { provide: CloudQuotaReservationContract, useClass: CloudQuotaReservationAdapter },
    { provide: SecretVaultPort, useFactory: createConfiguredSecretVault },
    { provide: CloudRunDispatcher, useClass: TypeOrmCloudRunDispatcher },
    { provide: DeploymentRevisionReader, useClass: TypeOrmDeploymentRevisionReader },
    { provide: TenantLimitReader, useClass: BillingTenantLimitReader },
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
    ByokModelService,
  ],
})
export class CloudModule {}
