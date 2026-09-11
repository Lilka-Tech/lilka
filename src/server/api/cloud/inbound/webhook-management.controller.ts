import { Body, Controller, Get, Headers, Param, Patch, Post } from '@nestjs/common';
import { WebhookEndpointService } from '../domain/services/webhook-endpoint.service';
import { RestTenantContextService } from './rest-tenant-context.service';

@Controller('v1/webhooks')
export class WebhookManagementController {
  constructor(
    private readonly webhooks: WebhookEndpointService,
    private readonly context: RestTenantContextService,
  ) {}

  @Get()
  async list(@Headers('authorization') auth?: string, @Headers('x-lilka-tenant-id') tenantId?: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read', 'endpoints:read');
    return this.webhooks.list(tenant.tenantId);
  }

  @Post()
  async create(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Body() body: { deploymentRevisionId: string; projectId: string; provider?: 'generic' | 'datadog'; mapping?: Record<string, string> },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'endpoints:write');
    return this.webhooks.create({ tenantId: tenant.tenantId, userId: tenant.userId, ...body });
  }

  @Patch(':id')
  async update(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() body: { mapping?: Record<string, string>; callback?: { url: string; secretRef: string; allowedDomains: string[] } | null; retentionDays?: number },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'endpoints:write');
    return this.webhooks.update(tenant.tenantId, id, body);
  }

  @Post(':id/rotate-secret')
  async rotate(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() body: { overlapSeconds?: number },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'endpoints:write');
    return this.webhooks.rotate(tenant.tenantId, id, body.overlapSeconds ?? 0);
  }

  @Post(':id/test')
  async test(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() payload: Record<string, unknown>,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'endpoints:write');
    return { canonicalInput: await this.webhooks.preview(tenant.tenantId, id, payload) };
  }

  @Get(':id/deliveries')
  async history(@Headers('authorization') auth: string | undefined, @Headers('x-lilka-tenant-id') tenantId: string | undefined, @Param('id') id: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read', 'endpoints:read');
    return this.webhooks.history(tenant.tenantId, id);
  }

  @Post(':id/disable')
  async disable(@Headers('authorization') auth: string | undefined, @Headers('x-lilka-tenant-id') tenantId: string | undefined, @Param('id') id: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'endpoints:write');
    return this.webhooks.disable(tenant.tenantId, id);
  }
}
