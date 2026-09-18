import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';
import { CurrentTenantContract } from '@/server/api/tenancy/domain/contracts/current-tenant.contract';
import type { MarketplaceContextData } from '../../../users/inbound/middlewares/marketplace-trpc.context';
import { ProjectMembershipService } from '../../domain/services/project-membership.service';
import { ProjectSecretService } from '../../domain/services/project-secret.service';
import {
  CreatedProjectSecretOutputSchema,
  type CreateProjectSecretInput,
  CreateProjectSecretInputSchema,
  type ListProjectSecretsInput,
  ListProjectSecretsInputSchema,
  type ProjectSecretIdInput,
  ProjectSecretIdInputSchema,
  ProjectSecretMetadataOutputSchema,
  ProjectSecretMutationSuccessSchema,
  RevealProjectSecretOutputSchema,
} from '../dtos/project-secret.dto';

/**
 * Project-scoped secret API. Every procedure gates on the `project_secrets` entitlement (Pro plan,
 * SEC-10) and then authorizes via the project role policy (Manager-only writes/reveal, SEC-05).
 * A Non-Manager is denied before any plaintext is produced (SEC-05). Listing returns metadata only
 * (masked, SEC-03).
 */
@Router()
export class ProjectSecretRouter {
  constructor(
    private readonly service: ProjectSecretService,
    private readonly entitlements: EntitlementPolicy,
    private readonly membership: ProjectMembershipService,
    private readonly currentTenant: CurrentTenantContract,
  ) {}

  @Mutation({ input: CreateProjectSecretInputSchema, output: CreatedProjectSecretOutputSchema })
  async createProjectSecret(@Ctx() ctx: MarketplaceContextData, @Input() input: CreateProjectSecretInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    await this.entitlements.require(tenantId, 'project_secrets');
    await this.membership.require(userId, input.projectId, 'secrets:write');
    const created = await this.service.create(input.projectId, userId, input.name, input.value);
    return { id: created.id };
  }

  @Query({ input: ListProjectSecretsInputSchema, output: ProjectSecretMetadataOutputSchema.array() })
  async listProjectSecrets(@Ctx() ctx: MarketplaceContextData, @Input() input: ListProjectSecretsInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    await this.entitlements.require(tenantId, 'project_secrets');
    await this.membership.require(userId, input.projectId, 'secrets:read');
    const secrets = await this.service.list(input.projectId);
    return secrets.map((secret) => ({
      id: secret.id,
      projectId: secret.projectId,
      name: secret.name,
      version: secret.version,
      status: secret.status,
      createdAt: secret.createdAt.toISOString(),
      updatedAt: secret.updatedAt.toISOString(),
    }));
  }

  @Mutation({ input: ProjectSecretIdInputSchema, output: RevealProjectSecretOutputSchema })
  async revealProjectSecret(@Ctx() ctx: MarketplaceContextData, @Input() input: ProjectSecretIdInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    await this.entitlements.require(tenantId, 'project_secrets');
    await this.membership.require(userId, input.projectId, 'secrets:read');
    return this.service.reveal(input.projectId, userId, input.secretId);
  }

  @Mutation({ input: ProjectSecretIdInputSchema, output: ProjectSecretMutationSuccessSchema })
  async revokeProjectSecret(@Ctx() ctx: MarketplaceContextData, @Input() input: ProjectSecretIdInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    await this.entitlements.require(tenantId, 'project_secrets');
    await this.membership.require(userId, input.projectId, 'secrets:write');
    await this.service.revoke(input.projectId, userId, input.secretId);
    return { success: true };
  }
}
