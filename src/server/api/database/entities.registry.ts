import { DesktopSignInEntity } from '../auth/domain/entities/desktop-sign-in.entity';
import { SecretVaultJournalEntity } from '../cloud/domain/entities/secret-vault-journal.entity';
import { ProjectSecretMetadataEntity } from '../projects/domain/entities/project-secret-metadata.entity';
import { ProjectSecretAuditEventEntity } from '../projects/domain/entities/project-secret-audit-event.entity';
import { SecretShareEntity } from '../projects/domain/entities/secret-share.entity';
import { CloudHarnessCheckpointEntity } from '../../runner/harness/domain/entities/cloud-harness-checkpoint.entity';
import { CloudHarnessSessionEntity } from '../../runner/harness/domain/entities/cloud-harness-session.entity';
import { AgencyCatalogEntryEntity } from '../agency-catalog/domain/entities/agency-catalog-entry.entity';
import { MarketplaceAppearanceIconEntity } from '../appearance/domain/entities/marketplace-appearance-icon.entity';
import { MarketplaceAppearanceThemeEntity } from '../appearance/domain/entities/marketplace-appearance-theme.entity';
import { AuthSessionEntity } from '../auth/domain/entities/auth-session.entity';
import { BillingCustomerEntity } from '../billing/domain/entities/billing-customer.entity';
import { BillingEventEntity } from '../billing/domain/entities/billing-event.entity';
import { BillingPlanEntity } from '../billing/domain/entities/billing-plan.entity';
import { BillingSubscriptionEntity } from '../billing/domain/entities/billing-subscription.entity';
import { QuotaReservationEntity } from '../billing/domain/entities/quota-reservation.entity';
import { UsageEventEntity } from '../billing/domain/entities/usage-event.entity';
import { UsageMeterExportEntity } from '../billing/domain/entities/usage-meter-export.entity';
import { CatalogEntitlementEntity } from '../catalog-publishing/domain/entities/catalog-entitlement.entity';
import { PublishedCatalogArtifactEntity } from '../catalog-publishing/domain/entities/published-catalog-artifact.entity';
import {
  CloudArtifactEntity,
  CloudDeploymentEntity,
  CloudDeploymentRevisionEntity,
  CloudRunArtifactEntity,
  CloudRunAttemptEntity,
  CloudRunEntity,
  CloudRunEventEntity,
  CloudRunOutboxEntity,
} from '../cloud/domain/entities/cloud-execution.entity';
import { CloudProjectFileEntity } from '../cloud/domain/entities/cloud-project-file.entity';
import { CloudAuditEventEntity, CloudCallbackDeliveryEntity, CloudDeadLetterEntity, CloudKillSwitchEntity } from '../cloud/domain/entities/operations.entity';
import { ProjectSharingStateEntity } from '../cloud/domain/entities/project-sharing-state.entity';
import { SecretBindingEntity, SecretMetadataEntity } from '../cloud/domain/entities/secret-metadata.entity';
import { WebhookDeliveryEntity } from '../cloud/domain/entities/webhook-delivery.entity';
import { WebhookEndpointEntity } from '../cloud/domain/entities/webhook-endpoint.entity';
import { CloudTaskCommentEntity, CloudTaskEntity } from '../cloud-tasks/domain/entities/cloud-task.entity';
import { TenantApiKeyEntity } from '../marketplace/domain/entities/api-key.entity';
import { ProjectEntity } from '../projects/domain/entities/project.entity';
import { ProjectInviteEntity } from '../projects/domain/entities/project-invite.entity';
import { ProjectMemberEntity } from '../projects/domain/entities/project-member.entity';
import { SkillCatalogEntryEntity } from '../skill-catalog/domain/entities/skill-catalog-entry.entity';
import { TenantEntity } from '../tenancy/domain/entities/tenant.entity';
import { TenantAuditEventEntity } from '../tenancy/domain/entities/tenant-audit-event.entity';
import { TenantInviteEntity } from '../tenancy/domain/entities/tenant-invite.entity';
import { TenantMemberEntity } from '../tenancy/domain/entities/tenant-member.entity';
import { UserEntity } from '../users/domain/entities/user.entity';

export const API_ENTITIES = [
  SecretVaultJournalEntity,
  ProjectSecretMetadataEntity,
  ProjectSecretAuditEventEntity,
  SecretShareEntity,
  DesktopSignInEntity,
  AgencyCatalogEntryEntity,
  MarketplaceAppearanceIconEntity,
  MarketplaceAppearanceThemeEntity,
  AuthSessionEntity,
  BillingCustomerEntity,
  BillingEventEntity,
  BillingPlanEntity,
  BillingSubscriptionEntity,
  QuotaReservationEntity,
  UsageEventEntity,
  UsageMeterExportEntity,
  CatalogEntitlementEntity,
  PublishedCatalogArtifactEntity,
  CloudArtifactEntity,
  CloudDeploymentEntity,
  CloudDeploymentRevisionEntity,
  CloudRunEntity,
  CloudRunAttemptEntity,
  CloudRunOutboxEntity,
  CloudRunEventEntity,
  CloudRunArtifactEntity,
  CloudAuditEventEntity,
  CloudKillSwitchEntity,
  CloudDeadLetterEntity,
  CloudCallbackDeliveryEntity,
  CloudProjectFileEntity,
  ProjectSharingStateEntity,
  SecretMetadataEntity,
  SecretBindingEntity,
  WebhookDeliveryEntity,
  WebhookEndpointEntity,
  CloudTaskEntity,
  CloudTaskCommentEntity,
  CloudHarnessSessionEntity,
  CloudHarnessCheckpointEntity,
  TenantApiKeyEntity,
  ProjectInviteEntity,
  ProjectMemberEntity,
  ProjectEntity,
  SkillCatalogEntryEntity,
  TenantAuditEventEntity,
  TenantInviteEntity,
  TenantMemberEntity,
  TenantEntity,
  UserEntity,
];
