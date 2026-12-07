import { BadRequestException, Body, Controller, Get, Headers, Param, Post } from '@nestjs/common';
import { TypeOrmCloudControlPlaneService } from '../domain/typeorm-cloud-control-plane.service';
import { RestTenantContextService } from './rest-tenant-context.service';

@Controller('v1/runs')
export class PublicRunsController {
  constructor(
    private readonly cloud: TypeOrmCloudControlPlaneService,
    private readonly context: RestTenantContextService,
  ) {}
  @Get() async list(@Headers('authorization') auth?: string, @Headers('x-lilka-tenant-id') tenantId?: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read', 'runs:read');
    return this.cloud.listRuns(tenant.tenantId);
  }
  @Post() async create(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: { deploymentId?: unknown; projectId?: unknown; payload?: unknown },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'runs:create');
    if (typeof body?.deploymentId !== 'string' || !body.deploymentId.trim()) throw new BadRequestException('deploymentId is required');
    if (typeof body.projectId !== 'string' || !body.projectId.trim()) throw new BadRequestException('projectId is required');
    return this.cloud.createRun(tenant.tenantId, tenant.userId, {
      deploymentId: body.deploymentId,
      idempotencyKey: idempotencyKey ?? '',
      payload: body.payload,
      projectId: body.projectId,
    });
  }
  @Get(':id') async get(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read', 'runs:read');
    return this.cloud.getRun(tenant.tenantId, id);
  }
  @Post(':id/cancel') async cancel(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'runs:cancel');
    return this.cloud.cancelRun(tenant.tenantId, id);
  }
  @Post(':id/retry') async retry(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Param('id') id: string,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'runs:create');
    return this.cloud.retryRun(tenant.tenantId, tenant.userId, id, idempotencyKey ?? '');
  }
}
