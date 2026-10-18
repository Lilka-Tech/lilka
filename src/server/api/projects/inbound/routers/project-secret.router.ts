import { ForbiddenException } from '@nestjs/common';
import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';
import { CurrentTenantContract } from '@/server/api/tenancy/domain/contracts/current-tenant.contract';
import { TenantRepository } from '@/server/api/tenancy/domain/repositories/tenant.repository';
import type { MarketplaceContextData } from '../../../users/inbound/middlewares/marketplace-trpc.context';
import { ProjectMembershipService } from '../../domain/services/project-membership.service';
import { ProjectSecretService } from '../../domain/services/project-secret.service';
import { SecretShareService } from '../../domain/services/secret-share.service';
import {
  CreatedProjectSecretOutputSchema,
  type CreateProjectSecretInput,
  CreateProjectSecretInputSchema,
  type CreateUserProjectSecretInput,
  CreateUserProjectSecretInputSchema,
  type CreateUserSecretInput,
  CreateUserSecretInputSchema,
  type ListProjectSecretsInput,
  ListProjectSecretsInputSchema,
  type ListSecretSharesInput,
  ListSecretSharesInputSchema,
  type ListUserProjectSecretsInput,
  ListUserProjectSecretsInputSchema,
  type ProjectSecretIdInput,
  ProjectSecretIdInputSchema,
  ProjectSecretMetadataOutputSchema,
  ProjectSecretMutationSuccessSchema,
  RevealProjectSecretOutputSchema,
  type RevealSharedSecretInput,
  RevealSharedSecretInputSchema,
  SecretShareOutputSchema,
  SharedSecretOutputSchema,
  type ShareSecretInput,
  ShareSecretInputSchema,
  type UserProjectSecretIdInput,
  UserProjectSecretIdInputSchema,
  type UserSecretIdInput,
  UserSecretIdInputSchema,
  UserSecretMetadataOutputSchema,
} from '../dtos/project-secret.dto';

/**
 * Project-scoped secret API. WRITE procedures (create, revoke) gate on the `project_secrets`
 * entitlement (Pro plan, SEC-10) AND the project role policy (Manager-only, `secrets:write`).
 * READ procedures (list, reveal) authorize on the role policy alone (`secrets:read`) and never
 * require the paid capability, so a downgraded (non-Pro) project keeps its secrets read-only
 * rather than losing read access (SEC-11, AD-011). A Non-Manager is denied before any plaintext is
 * produced (SEC-05). Listing returns metadata only (masked, SEC-03).
 */
@Router()
export class ProjectSecretRouter {
  constructor(
    private readonly service: ProjectSecretService,
    private readonly entitlements: EntitlementPolicy,
    private readonly membership: ProjectMembershipService,
    private readonly currentTenant: CurrentTenantContract,
    private readonly shares: SecretShareService,
    private readonly tenants: TenantRepository,
  ) {}

  @Mutation({
    input: CreateProjectSecretInputSchema,
    output: CreatedProjectSecretOutputSchema,
  })
  async createProjectSecret(@Ctx() ctx: MarketplaceContextData, @Input() input: CreateProjectSecretInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    // Write: paid capability + Manager role (SEC-10, SEC-05).
    await this.entitlements.require(tenantId, 'project_secrets');
    await this.membership.require(userId, input.projectId, 'secrets:write', tenantId);
    const created = await this.service.create(input.projectId, userId, input.name, input.value, tenantId);
    return { id: created.id };
  }

  @Query({
    input: ListProjectSecretsInputSchema,
    output: ProjectSecretMetadataOutputSchema.array(),
  })
  async listProjectSecrets(@Ctx() ctx: MarketplaceContextData, @Input() input: ListProjectSecretsInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    // Read: role permission only — never the paid capability, so downgrade preserves read (SEC-11, AD-011).
    await this.membership.require(userId, input.projectId, 'secrets:read', tenantId);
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

  @Mutation({
    input: ProjectSecretIdInputSchema,
    output: RevealProjectSecretOutputSchema,
  })
  async revealProjectSecret(@Ctx() ctx: MarketplaceContextData, @Input() input: ProjectSecretIdInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    // Read: role permission only — never the paid capability, so downgrade preserves read (SEC-11, AD-011).
    await this.membership.require(userId, input.projectId, 'secrets:read', tenantId);
    return this.service.reveal(input.projectId, userId, input.secretId);
  }

  @Mutation({
    input: ProjectSecretIdInputSchema,
    output: ProjectSecretMutationSuccessSchema,
  })
  async revokeProjectSecret(@Ctx() ctx: MarketplaceContextData, @Input() input: ProjectSecretIdInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    // Write: paid capability + Manager role (SEC-10, SEC-05, SEC-11 blocks write on downgrade).
    await this.entitlements.require(tenantId, 'project_secrets');
    await this.membership.require(userId, input.projectId, 'secrets:write', tenantId);
    await this.service.revoke(input.projectId, userId, input.secretId, tenantId);
    return { success: true };
  }

  // --- User-scoped (personal) secrets: usable by any agent/script the user runs. ---
  // Authorization is tenant membership (CurrentTenantContract), since a personal secret is not
  // bound to a project role. WRITE gates on the `project_secrets` entitlement (Pro); READ authorizes
  // on membership alone so a downgraded user keeps read-only access (mirrors project-scope AD-011).

  @Mutation({
    input: CreateUserSecretInputSchema,
    output: CreatedProjectSecretOutputSchema,
  })
  async createUserSecret(@Ctx() ctx: MarketplaceContextData, @Input() input: CreateUserSecretInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    await this.entitlements.require(tenantId, 'project_secrets');
    const created = await this.service.createScoped({ scope: 'user', ownerId: userId }, userId, input.name, input.value, tenantId);
    return { id: created.id };
  }

  @Query({ output: UserSecretMetadataOutputSchema.array() })
  async listUserSecrets(@Ctx() ctx: MarketplaceContextData) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    const secrets = await this.service.listScoped({ scope: 'user', ownerId: userId });
    return secrets.map((secret) => ({
      id: secret.id,
      name: secret.name,
      version: secret.version,
      status: secret.status,
      createdAt: secret.createdAt.toISOString(),
      updatedAt: secret.updatedAt.toISOString(),
    }));
  }

  @Mutation({
    input: UserSecretIdInputSchema,
    output: RevealProjectSecretOutputSchema,
  })
  async revealUserSecret(@Ctx() ctx: MarketplaceContextData, @Input() input: UserSecretIdInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    return this.service.revealScoped({ scope: 'user', ownerId: userId }, userId, input.secretId);
  }

  @Mutation({
    input: UserSecretIdInputSchema,
    output: ProjectSecretMutationSuccessSchema,
  })
  async revokeUserSecret(@Ctx() ctx: MarketplaceContextData, @Input() input: UserSecretIdInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    await this.entitlements.require(tenantId, 'project_secrets');
    await this.service.revokeScoped({ scope: 'user', ownerId: userId }, userId, input.secretId, tenantId);
    return { success: true };
  }

  // --- User-in-project (personal, scoped to one project) secrets, AD-022 ---
  // Authorization is project membership (any member manages their own secrets, no Manager role).
  // The owner is always the caller's userId. WRITE gates on `project_secrets` (Pro); READ authorizes
  // on membership alone so a downgraded user keeps read-only access. A non-member is denied before
  // any plaintext is produced (SEC-23, SEC-25, SEC-26). Precedence at runtime is project → user_project
  // → user (AD-022).

  @Mutation({
    input: CreateUserProjectSecretInputSchema,
    output: CreatedProjectSecretOutputSchema,
  })
  async createUserProjectSecret(@Ctx() ctx: MarketplaceContextData, @Input() input: CreateUserProjectSecretInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    await this.entitlements.require(tenantId, 'project_secrets');
    await this.membership.require(userId, input.projectId, 'project:read', tenantId);
    const created = await this.service.createScoped(
      { scope: 'user_project', ownerId: userId, projectId: input.projectId },
      userId,
      input.name,
      input.value,
      tenantId,
    );
    return { id: created.id };
  }

  @Query({
    input: ListUserProjectSecretsInputSchema,
    output: UserSecretMetadataOutputSchema.array(),
  })
  async listUserProjectSecrets(@Ctx() ctx: MarketplaceContextData, @Input() input: ListUserProjectSecretsInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    await this.membership.require(userId, input.projectId, 'project:read', tenantId);
    const secrets = await this.service.listScoped({
      scope: 'user_project',
      ownerId: userId,
      projectId: input.projectId,
    });
    return secrets.map((secret) => ({
      id: secret.id,
      name: secret.name,
      version: secret.version,
      status: secret.status,
      createdAt: secret.createdAt.toISOString(),
      updatedAt: secret.updatedAt.toISOString(),
    }));
  }

  @Mutation({
    input: UserProjectSecretIdInputSchema,
    output: RevealProjectSecretOutputSchema,
  })
  async revealUserProjectSecret(@Ctx() ctx: MarketplaceContextData, @Input() input: UserProjectSecretIdInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    await this.membership.require(userId, input.projectId, 'project:read', tenantId);
    return this.service.revealScoped({ scope: 'user_project', ownerId: userId, projectId: input.projectId }, userId, input.secretId);
  }

  @Mutation({
    input: UserProjectSecretIdInputSchema,
    output: ProjectSecretMutationSuccessSchema,
  })
  async revokeUserProjectSecret(@Ctx() ctx: MarketplaceContextData, @Input() input: UserProjectSecretIdInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    await this.entitlements.require(tenantId, 'project_secrets');
    await this.membership.require(userId, input.projectId, 'project:read', tenantId);
    await this.service.revokeScoped({ scope: 'user_project', ownerId: userId, projectId: input.projectId }, userId, input.secretId, tenantId);
    return { success: true };
  }

  // --- Secret sharing (in-tenant, Pro `cloud_sharing`) ---
  // Sharing/unsharing are WRITES gated on the `cloud_sharing` capability. Listing the caller's own
  // received shares is a READ and only requires tenant membership. Revealing a shared secret goes
  // through the audited shared-reveal path and is denied unless an active grant exists.

  @Mutation({ input: ShareSecretInputSchema, output: SecretShareOutputSchema })
  async shareSecret(@Ctx() ctx: MarketplaceContextData, @Input() input: ShareSecretInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    await this.entitlements.require(tenantId, 'cloud_sharing');
    if (!(await this.tenants.findMembership(tenantId, input.granteeUserId)))
      throw new ForbiddenException('Secret recipient must belong to the selected tenant');
    const share = await this.shares.share(tenantId, userId, input.secretId, input.granteeUserId);
    return {
      id: share.id,
      secretId: share.secretId,
      granteeUserId: share.granteeUserId,
      createdAt: share.createdAt.toISOString(),
    };
  }

  @Mutation({
    input: ShareSecretInputSchema,
    output: ProjectSecretMutationSuccessSchema,
  })
  async unshareSecret(@Ctx() ctx: MarketplaceContextData, @Input() input: ShareSecretInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    await this.entitlements.require(tenantId, 'cloud_sharing');
    await this.shares.unshare(userId, input.secretId, input.granteeUserId);
    return { success: true };
  }

  @Query({
    input: ListSecretSharesInputSchema,
    output: SecretShareOutputSchema.array(),
  })
  async listSecretShares(@Ctx() ctx: MarketplaceContextData, @Input() input: ListSecretSharesInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    const rows = await this.shares.listSharesFor(userId, input.secretId);
    return rows.map((row) => ({
      id: row.id,
      secretId: row.secretId,
      granteeUserId: row.granteeUserId,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  @Query({ output: SharedSecretOutputSchema.array() })
  async listSecretsSharedWithMe(@Ctx() ctx: MarketplaceContextData) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    const rows = await this.shares.listSharedWith(userId, tenantId);
    const result: Array<{ secretId: string; grantorUserId: string; createdAt: string; name: string; version: number; status: 'active' | 'revoked' }> = [];
    for (const row of rows) {
      const metadata = await this.service.loadById(row.secretId);
      if (!metadata || metadata.status !== 'active' || metadata.scope !== 'user' || metadata.ownerId !== row.grantorUserId) continue;
      result.push({
        secretId: row.secretId,
        grantorUserId: row.grantorUserId,
        createdAt: row.createdAt.toISOString(),
        name: metadata.name,
        version: metadata.version,
        status: metadata.status,
      });
    }
    return result;
  }

  @Mutation({
    input: RevealSharedSecretInputSchema,
    output: RevealProjectSecretOutputSchema,
  })
  async revealSharedSecret(@Ctx() ctx: MarketplaceContextData, @Input() input: RevealSharedSecretInput) {
    const { userId, tenantId } = await this.currentTenant.require(ctx);
    return this.shares.revealShared(userId, input.secretId, tenantId);
  }
}
