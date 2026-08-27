import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { MarketplaceModule } from '../marketplace/marketplace.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import { CloudRunDispatcher, DeploymentRevisionReader, TenantLimitReader } from './domain/cloud-ports';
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
import { CloudMaintenanceWorkerService } from './domain/services/cloud-maintenance-worker.service';
import { CloudOperationsService } from './domain/services/cloud-operations.service';
import { EgressPolicyService } from './domain/services/egress-policy.service';
import { PayloadMapperService } from './domain/services/payload-mapper.service';
import { CloudRedactionService } from './domain/services/redaction.service';
import { SecretManagementService } from './domain/services/secret-management.service';
import { EncryptedEnvironmentVault, SecretVaultPort, WorkloadSecretBroker } from './domain/services/secret-vault.service';
import { WebhookEndpointService } from './domain/services/webhook-endpoint.service';
import { WebhookSecurityService } from './domain/services/webhook-security.service';
import { TypeOrmCloudControlPlaneService } from './domain/typeorm-cloud-control-plane.service';
import { CloudControlPlaneController } from './inbound/cloud-control-plane.controller';
import { CloudOperationsController } from './inbound/cloud-operations.controller';
import { PublicRunsController } from './inbound/public-runs.controller';
import { RestTenantContextService } from './inbound/rest-tenant-context.service';
import { WebhookIngressController } from './inbound/webhook-ingress.controller';
import { WebhookManagementController } from './inbound/webhook-management.controller';
import { BillingTenantLimitReader, TypeOrmCloudRunDispatcher, TypeOrmDeploymentRevisionReader } from './outbound/typeorm-cloud-control-plane.adapter';

@Module({
  imports: [
    AuthModule,
    BillingModule,
    TenancyModule,
    MarketplaceModule,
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
    ]),
  ],
  controllers: [WebhookIngressController, WebhookManagementController, CloudControlPlaneController, PublicRunsController, CloudOperationsController],
  providers: [
    WebhookSecurityService,
    PayloadMapperService,
    EgressPolicyService,
    CallbackService,
    CallbackWorkerService,
    CloudMaintenanceWorkerService,
    CloudOperationsService,
    CloudRedactionService,
    WorkloadSecretBroker,
    WebhookEndpointService,
    SecretManagementService,
    ByokModelService,
    RestTenantContextService,
    TypeOrmCloudControlPlaneService,
    { provide: SecretVaultPort, useClass: EncryptedEnvironmentVault },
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
    DeploymentRevisionReader,
    TenantLimitReader,
    SecretManagementService,
    ByokModelService,
  ],
})
export class CloudModule {}
