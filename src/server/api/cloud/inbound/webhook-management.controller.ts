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
    return (await this.webhooks.list(tenant.tenantId)).map(safeEndpoint);
  }

  @Post()
  async create(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Body() body: { deploymentRevisionId: string; projectId: string; provider?: 'generic' | 'datadog'; mapping?: Record<string, string> },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'endpoints:write');
    const result = await this.webhooks.create({
      deploymentRevisionId: body.deploymentRevisionId,
      projectId: body.projectId,
      provider: body.provider,
      mapping: body.mapping,
      tenantId: tenant.tenantId,
      userId: tenant.userId,
    });
    return { ...result, endpoint: safeEndpoint(result.endpoint) };
  }

  @Patch(':id')
  async update(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() body: { mapping?: Record<string, string>; callback?: { url: string; secretRef: string; allowedDomains: string[] } | null; retentionDays?: number },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'endpoints:write');
    await this.webhooks.authorizeEndpoint(tenant.tenantId, tenant.userId, id, true);
    return safeEndpoint(await this.webhooks.update(tenant.tenantId, id, body));
  }

  @Post(':id/rotate-secret')
  async rotate(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() body: { overlapSeconds?: number },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'endpoints:write');
    await this.webhooks.authorizeEndpoint(tenant.tenantId, tenant.userId, id, true);
    const result = await this.webhooks.rotate(tenant.tenantId, id, body.overlapSeconds ?? 0);
    return { ...result, endpoint: safeEndpoint(result.endpoint) };
  }

  @Post(':id/test')
  async test(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() payload: Record<string, unknown>,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'endpoints:write');
    await this.webhooks.authorizeEndpoint(tenant.tenantId, tenant.userId, id, false);
    return { canonicalInput: await this.webhooks.preview(tenant.tenantId, id, payload) };
  }

  @Get(':id/deliveries')
  async history(@Headers('authorization') auth: string | undefined, @Headers('x-lilka-tenant-id') tenantId: string | undefined, @Param('id') id: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read', 'endpoints:read');
    await this.webhooks.authorizeEndpoint(tenant.tenantId, tenant.userId, id, false);
    return this.webhooks.history(tenant.tenantId, id);
  }

  @Post(':id/disable')
  async disable(@Headers('authorization') auth: string | undefined, @Headers('x-lilka-tenant-id') tenantId: string | undefined, @Param('id') id: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'endpoints:write');
    await this.webhooks.authorizeEndpoint(tenant.tenantId, tenant.userId, id, true);
    return safeEndpoint(await this.webhooks.disable(tenant.tenantId, id));
  }
}

function safeEndpoint(endpoint: import('../domain/entities/webhook-endpoint.entity').WebhookEndpointEntity) {
  const { secretHash, previousSecretHash, ...safe } = endpoint;
  return safe;
}
