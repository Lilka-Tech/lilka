import { BadRequestException, Body, Controller, Get, Headers, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { EntitlementPolicy } from '@/server/api/billing/domain/services/entitlement.policy';
import { SecretVaultJournalService } from '@/server/api/shared/secrets/secret-vault-journal.service';
import { SecretManagementService } from '../domain/services/secret-management.service';
import { RestTenantContextService } from './rest-tenant-context.service';

const valueSchema = z.string().min(1).max(100_000);
const createSchema = z.object({ name: z.string().min(2).max(128), value: valueSchema }).strict();
const rotateSchema = z.object({ value: valueSchema }).strict();
function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new BadRequestException('Invalid cloud secret request');
  return parsed.data;
}

/** Tenant cloud-worker vault. Separate from personal and project managed secrets. No reveal API. */
@Controller('v1/cloud/secrets')
export class CloudSecretsController {
  constructor(
    private readonly secrets: SecretManagementService,
    private readonly context: RestTenantContextService,
    private readonly entitlements: EntitlementPolicy,
    private readonly journal: SecretVaultJournalService,
  ) {}

  @Get('maintenance-status')
  async maintenanceStatus(@Headers('authorization') auth?: string, @Headers('x-lilka-tenant-id') tenantId?: string) {
    const tenant = await this.context.require(auth, tenantId, 'secrets:read');
    return this.journal.status(tenant.tenantId);
  }

  @Get()
  async list(@Headers('authorization') auth?: string, @Headers('x-lilka-tenant-id') tenantId?: string) {
    const tenant = await this.context.require(auth, tenantId, 'secrets:read');
    return this.secrets.list(tenant.tenantId);
  }

  @Post()
  async create(@Headers('authorization') auth: string | undefined, @Headers('x-lilka-tenant-id') tenantId: string | undefined, @Body() body: unknown) {
    const tenant = await this.context.require(auth, tenantId, 'secrets:write');
    await this.entitlements.require(tenant.tenantId, 'project_secrets');
    const input = parse(createSchema, body);
    return this.secrets.create(tenant.tenantId, tenant.userId, input.name, input.value);
  }

  @Post(':id/rotate')
  async rotate(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'secrets:write');
    await this.entitlements.require(tenant.tenantId, 'project_secrets');
    const input = parse(rotateSchema, body);
    return this.secrets.rotate(tenant.tenantId, tenant.userId, parse(z.uuid(), id), input.value);
  }

  @Post(':id/revoke')
  async revoke(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'secrets:write');
    await this.entitlements.require(tenant.tenantId, 'project_secrets');
    parse(z.object({}).strict(), body ?? {});
    await this.secrets.revoke(tenant.tenantId, tenant.userId, parse(z.uuid(), id));
    return { success: true };
  }
}
