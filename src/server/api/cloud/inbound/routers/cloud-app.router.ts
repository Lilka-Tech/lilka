import { Ctx, Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { CurrentTenantContract } from '@/server/api/tenancy/domain/contracts/current-tenant.contract';
import type { MarketplaceContextData } from '@/server/api/users/inbound/middlewares/marketplace-trpc.context';
import {
  CloudAppFilePathSchema,
  type CloudAppRevisionInput,
  CloudAppRevisionInputSchema,
  type CloudModulePublishInput,
  CloudModulePublishSchema,
} from '../../domain/dtos/cloud-app-revision.dto';
import { CloudAppActivationService } from '../../domain/services/cloud-app-activation.service';
import { CloudAppAuditService } from '../../domain/services/cloud-app-audit.service';
import { CloudAppModuleService } from '../../domain/services/cloud-app-module.service';
import { CloudAppPublicationService } from '../../domain/services/cloud-app-publication.service';
import { CloudAppUsageService } from '../../domain/services/cloud-app-usage.service';
import { TypeOrmCloudControlPlaneService } from '../../domain/typeorm-cloud-control-plane.service';

const CreateAppSchema = z.strictObject({ projectId: z.uuid(), name: z.string().trim().min(1).max(100) });
const AppIdSchema = z.object({ id: z.uuid() });
const AppPolicySchema = z.strictObject({ appId: z.uuid(), approverIds: z.array(z.uuid()).max(100) });
const AppRevisionSchema = z.strictObject({ appId: z.uuid(), revisionId: z.uuid() });
const AppRunSchema = AppRevisionSchema.extend({
  agencyName: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/),
  idempotencyKey: z.string().trim().min(1).max(128),
  payload: z.json(),
});
const AppRunStatusInputSchema = z.strictObject({ appId: z.uuid(), runId: z.uuid() });
const AppRunStatusOutputSchema = z.object({ runId: z.uuid(), revisionId: z.uuid(), status: z.string(), outcome: z.json().nullable() });
const RunOutputSchema = z.object({ runId: z.uuid() });
const AuditInputSchema = z.strictObject({ appId: z.uuid(), revisionId: z.uuid().optional(), limit: z.number().int().min(1).max(200).default(100) });
const AuditOutputSchema = z.array(
  z.object({
    id: z.uuid(),
    revisionId: z.uuid().nullable(),
    runId: z.uuid().nullable(),
    actorId: z.string().nullable(),
    action: z.string(),
    occurredAt: z.iso.datetime(),
  }),
);
const UsageInputSchema = z.strictObject({ appId: z.uuid(), from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }) });
const UsageOutputSchema = z.object({ inputTokens: z.string(), outputTokens: z.string() });
const ReadRevisionInputSchema = z.strictObject({ appId: z.uuid(), revisionId: z.uuid().optional(), path: CloudAppFilePathSchema.optional() });
const ReadRevisionOutputSchema = z.object({
  id: z.uuid(),
  digest: z.string(),
  active: z.boolean(),
  contents: z.string().nullable(),
  files: z.array(z.object({ path: z.string(), checksum: z.string(), size: z.number() })),
  agencies: z.array(z.string()),
  modules: z.array(z.string()),
});
const ModuleVersionSchema = z.object({ id: z.uuid(), digest: z.string() });
const ModuleShareSchema = z.strictObject({ versionId: z.uuid(), recipientTenantId: z.uuid() });
const ModuleInputSchema = AppRevisionSchema.extend({ name: z.string().min(1).max(64), path: CloudAppFilePathSchema.optional() });
const ModuleOutputSchema = z.object({
  versionId: z.uuid(),
  digest: z.string(),
  configuration: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  files: z.array(z.object({ path: z.string(), checksum: z.string(), size: z.number() })),
  contents: z.string().nullable(),
});
const SuccessSchema = z.object({ success: z.literal(true) });
const RevisionOutputSchema = z.object({ id: z.uuid(), appId: z.uuid(), digest: z.string() });

@Router({ alias: 'cloudApps' })
export class CloudAppRouter {
  constructor(
    private readonly currentTenant: CurrentTenantContract,
    private readonly publication: CloudAppPublicationService,
    private readonly activation: CloudAppActivationService,
    private readonly execution: TypeOrmCloudControlPlaneService,
    private readonly auditService: CloudAppAuditService,
    private readonly usageService: CloudAppUsageService,
    private readonly moduleService: CloudAppModuleService,
  ) {}

  @Mutation({ input: CreateAppSchema, output: AppIdSchema })
  async create(@Ctx() ctx: MarketplaceContextData, @Input() input: z.infer<typeof CreateAppSchema>) {
    const { tenantId, userId } = await this.currentTenant.require(ctx, 'resources:write');
    return this.publication.create(tenantId, userId, input.projectId, input.name);
  }

  @Mutation({ input: CloudAppRevisionInputSchema, output: RevisionOutputSchema })
  async publish(@Ctx() ctx: MarketplaceContextData, @Input() input: CloudAppRevisionInput) {
    const { tenantId, userId } = await this.currentTenant.require(ctx, 'resources:write');
    return this.publication.publish(tenantId, userId, input);
  }

  @Mutation({ input: AppPolicySchema, output: SuccessSchema })
  async setApprovalPolicy(@Ctx() ctx: MarketplaceContextData, @Input() input: z.infer<typeof AppPolicySchema>) {
    const { tenantId, userId } = await this.currentTenant.require(ctx, 'tenant:manage');
    await this.activation.setPolicy(tenantId, input.appId, userId, input.approverIds);
    return { success: true as const };
  }

  @Mutation({ input: AppRevisionSchema, output: SuccessSchema })
  async approve(@Ctx() ctx: MarketplaceContextData, @Input() input: z.infer<typeof AppRevisionSchema>) {
    const { tenantId, userId } = await this.currentTenant.require(ctx, 'resources:write');
    await this.activation.approve(tenantId, input.appId, input.revisionId, userId);
    return { success: true as const };
  }

  @Mutation({ input: AppRevisionSchema, output: SuccessSchema })
  async activate(@Ctx() ctx: MarketplaceContextData, @Input() input: z.infer<typeof AppRevisionSchema>) {
    const { tenantId, userId } = await this.currentTenant.require(ctx, 'resources:write');
    await this.activation.activate(tenantId, input.appId, input.revisionId, userId);
    return { success: true as const };
  }

  @Mutation({ input: AppRunSchema, output: RunOutputSchema })
  async run(@Ctx() ctx: MarketplaceContextData, @Input() input: z.infer<typeof AppRunSchema>) {
    const { tenantId, userId } = await this.currentTenant.require(ctx, 'resources:write');
    return this.execution.createAppRun(tenantId, userId, input);
  }

  @Query({ input: AppRunStatusInputSchema, output: AppRunStatusOutputSchema })
  async runStatus(@Ctx() ctx: MarketplaceContextData, @Input() input: z.infer<typeof AppRunStatusInputSchema>) {
    const { tenantId, userId } = await this.currentTenant.require(ctx, 'resources:read');
    return this.execution.getAppRun(tenantId, userId, input.appId, input.runId);
  }

  @Query({ input: AuditInputSchema, output: AuditOutputSchema })
  async audit(@Ctx() ctx: MarketplaceContextData, @Input() input: z.infer<typeof AuditInputSchema>) {
    const { tenantId, userId } = await this.currentTenant.require(ctx, 'resources:read');
    return this.auditService.list(tenantId, userId, input.appId, input.limit, input.revisionId);
  }

  @Query({ input: UsageInputSchema, output: UsageOutputSchema })
  async usage(@Ctx() ctx: MarketplaceContextData, @Input() input: z.infer<typeof UsageInputSchema>) {
    const { tenantId, userId } = await this.currentTenant.require(ctx, 'resources:read');
    return this.usageService.totals(tenantId, userId, input.appId, new Date(input.from), new Date(input.to));
  }

  @Query({ input: ReadRevisionInputSchema, output: ReadRevisionOutputSchema })
  async revision(@Ctx() ctx: MarketplaceContextData, @Input() input: z.infer<typeof ReadRevisionInputSchema>) {
    const { tenantId, userId } = await this.currentTenant.require(ctx, 'resources:read');
    return this.publication.read(tenantId, userId, input.appId, input.revisionId, input.path);
  }

  @Mutation({ input: CloudModulePublishSchema, output: ModuleVersionSchema })
  async publishModule(@Ctx() ctx: MarketplaceContextData, @Input() input: CloudModulePublishInput) {
    const { tenantId, userId } = await this.currentTenant.require(ctx, 'resources:write');
    return this.moduleService.publish(tenantId, userId, input);
  }

  @Mutation({ input: ModuleShareSchema, output: SuccessSchema })
  async shareModule(@Ctx() ctx: MarketplaceContextData, @Input() input: z.infer<typeof ModuleShareSchema>) {
    const { tenantId } = await this.currentTenant.require(ctx, 'tenant:manage');
    await this.moduleService.share(tenantId, input.versionId, input.recipientTenantId);
    return { success: true as const };
  }

  @Query({ input: ModuleInputSchema, output: ModuleOutputSchema })
  async module(@Ctx() ctx: MarketplaceContextData, @Input() input: z.infer<typeof ModuleInputSchema>) {
    const { tenantId, userId } = await this.currentTenant.require(ctx, 'resources:read');
    return this.moduleService.resolve(tenantId, userId, input.appId, input.revisionId, input.name, input.path);
  }
}
