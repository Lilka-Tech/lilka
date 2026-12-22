import { SecretVaultJournalEntity } from '@/server/api/shared/secrets/entities/secret-vault-journal.entity';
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
import { CloudProjectFileEntity } from '@/server/apps/coding-agents/cloud/domain/entities/cloud-project-file.entity';
import {
  CloudAuditEventEntity,
  CloudCallbackDeliveryEntity,
  CloudDeadLetterEntity,
  CloudKillSwitchEntity,
} from '@/server/apps/coding-agents/cloud/domain/entities/operations.entity';
import { ProjectSharingStateEntity } from '@/server/apps/coding-agents/cloud/domain/entities/project-sharing-state.entity';
import { SecretBindingEntity, SecretMetadataEntity } from '@/server/apps/coding-agents/cloud/domain/entities/secret-metadata.entity';
import { WebhookDeliveryEntity } from '@/server/apps/coding-agents/cloud/domain/entities/webhook-delivery.entity';
import { WebhookEndpointEntity } from '@/server/apps/coding-agents/cloud/domain/entities/webhook-endpoint.entity';
import { CloudTaskCommentEntity, CloudTaskEntity } from '@/server/apps/coding-agents/cloud-tasks/domain/entities/cloud-task.entity';
import { CloudHarnessCheckpointEntity } from '@/server/apps/coding-agents/runner/harness/domain/entities/cloud-harness-checkpoint.entity';
import { CloudHarnessSessionEntity } from '@/server/apps/coding-agents/runner/harness/domain/entities/cloud-harness-session.entity';
import { AgencyCatalogEntryEntity } from '@/server/marketplace/agency-catalog/domain/entities/agency-catalog-entry.entity';
import { MarketplaceAppearanceIconEntity } from '@/server/marketplace/appearance/domain/entities/marketplace-appearance-icon.entity';
import { MarketplaceAppearanceThemeEntity } from '@/server/marketplace/appearance/domain/entities/marketplace-appearance-theme.entity';
import { CatalogEntitlementEntity } from '@/server/marketplace/catalog-publishing/domain/entities/catalog-entitlement.entity';
import { PublishedCatalogArtifactEntity } from '@/server/marketplace/catalog-publishing/domain/entities/published-catalog-artifact.entity';
import { TenantApiKeyEntity } from '@/server/marketplace/marketplace/domain/entities/api-key.entity';
import { SkillCatalogEntryEntity } from '@/server/marketplace/skill-catalog/domain/entities/skill-catalog-entry.entity';
import { AuthSessionEntity } from '../auth/domain/entities/auth-session.entity';
import { DesktopSignInEntity } from '../auth/domain/entities/desktop-sign-in.entity';
import { BillingCustomerEntity } from '../billing/domain/entities/billing-customer.entity';
import { BillingEventEntity } from '../billing/domain/entities/billing-event.entity';
import { BillingPlanEntity } from '../billing/domain/entities/billing-plan.entity';
import { BillingSubscriptionEntity } from '../billing/domain/entities/billing-subscription.entity';
import { QuotaReservationEntity } from '../billing/domain/entities/quota-reservation.entity';
import { UsageEventEntity } from '../billing/domain/entities/usage-event.entity';
import { UsageMeterExportEntity } from '../billing/domain/entities/usage-meter-export.entity';
// nestjs-doctor-ignore-next-line architecture/require-module-boundaries
import { PaperEntity } from '../papers/domain/entities/paper.entity';
import { ProjectEntity } from '../projects/domain/entities/project.entity';
import { ProjectInviteEntity } from '../projects/domain/entities/project-invite.entity';
import { ProjectMemberEntity } from '../projects/domain/entities/project-member.entity';
import { ProjectSecretAuditEventEntity } from '../projects/domain/entities/project-secret-audit-event.entity';
import { ProjectSecretMetadataEntity } from '../projects/domain/entities/project-secret-metadata.entity';
import { SecretShareEntity } from '../projects/domain/entities/secret-share.entity';
import { TenantEntity } from '../tenancy/domain/entities/tenant.entity';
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
  PaperEntity,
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
  TenantMemberEntity,
  TenantEntity,
  UserEntity,
];
