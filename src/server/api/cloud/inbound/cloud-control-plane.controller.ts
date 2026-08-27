import { Body, Controller, Get, Headers, Param, Patch, Post } from '@nestjs/common';
import { TypeOrmCloudControlPlaneService } from '../domain/typeorm-cloud-control-plane.service';
import { RestTenantContextService } from './rest-tenant-context.service';

@Controller('v1/cloud')
export class CloudControlPlaneController {
  constructor(
    private readonly cloud: TypeOrmCloudControlPlaneService,
    private readonly context: RestTenantContextService,
  ) {}

  @Get('deployments')
  async listDeployments(@Headers('authorization') auth?: string, @Headers('x-lilka-tenant-id') tenantId?: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read');
    return this.cloud.listDeployments(tenant.tenantId);
  }

  @Post('deployments')
  async createDeployment(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Body() body: { name: string },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write');
    return this.cloud.createDeployment(tenant.tenantId, body.name);
  }

  @Patch('deployments/:id')
  async updateDeployment(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() body: { name?: string; status?: 'active' | 'inactive' },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write');
    return this.cloud.updateDeployment(tenant.tenantId, id, body);
  }

  @Post('deployments/:id/revisions')
  async createRevision(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() body: { artifactDigest: string; policy?: Record<string, unknown>; bindings?: Record<string, string> },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write');
    return this.cloud.createRevision(tenant.tenantId, id, body);
  }

  @Post('deployments/:id/activate')
  async activate(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() body: { revisionId: string },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write');
    return this.cloud.activateRevision(tenant.tenantId, id, body.revisionId);
  }

  @Post('deployments/:id/rollback')
  async rollback(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Body() body: { revisionId: string },
  ) {
    return this.activate(auth, tenantId, id, body);
  }

  @Post('deployments/:id/disable')
  async disable(@Headers('authorization') auth: string | undefined, @Headers('x-lilka-tenant-id') tenantId: string | undefined, @Param('id') id: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write');
    return this.cloud.updateDeployment(tenant.tenantId, id, { status: 'inactive' });
  }

  @Get('runs')
  async listRuns(@Headers('authorization') auth?: string, @Headers('x-lilka-tenant-id') tenantId?: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read', 'runs:read');
    return this.cloud.listRuns(tenant.tenantId);
  }

  @Post('runs')
  async createRun(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: { deploymentId: string; input: unknown },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'runs:create');
    return this.cloud.createRun(tenant.tenantId, { deploymentId: body.deploymentId, idempotencyKey: idempotencyKey ?? '', payload: body.input });
  }

  @Get('runs/:id')
  async getRun(@Headers('authorization') auth: string | undefined, @Headers('x-lilka-tenant-id') tenantId: string | undefined, @Param('id') id: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read', 'runs:read');
    return this.cloud.getRun(tenant.tenantId, id);
  }

  @Post('runs/:id/cancel')
  async cancel(@Headers('authorization') auth: string | undefined, @Headers('x-lilka-tenant-id') tenantId: string | undefined, @Param('id') id: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'runs:cancel');
    return this.cloud.cancelRun(tenant.tenantId, id);
  }

  @Post('runs/:id/retry')
  async retry(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Param('id') id: string,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'runs:create');
    return this.cloud.retryRun(tenant.tenantId, id, idempotencyKey ?? '');
  }

  @Get('runs/:id/events')
  async events(@Headers('authorization') auth: string | undefined, @Headers('x-lilka-tenant-id') tenantId: string | undefined, @Param('id') id: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read', 'runs:read');
    return this.cloud.listEvents(tenant.tenantId, id);
  }

  @Get('runs/:id/artifacts')
  async artifacts(@Headers('authorization') auth: string | undefined, @Headers('x-lilka-tenant-id') tenantId: string | undefined, @Param('id') id: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read', 'runs:read');
    return this.cloud.listArtifacts(tenant.tenantId, id);
  }
}
