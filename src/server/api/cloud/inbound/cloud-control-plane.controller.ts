import { BadRequestException, Body, Controller, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import type { CloudManifest } from '../domain/cloud-manifest';
import type { SnapshotAgencySource, SnapshotAgentSource } from '../domain/cloud-snapshot.builder';
import { CloudArtifactPublishingService } from '../domain/services/cloud-artifact-publishing.service';
import { TypeOrmCloudControlPlaneService } from '../domain/typeorm-cloud-control-plane.service';
import { RestTenantContextService } from './rest-tenant-context.service';

@Controller('v1/cloud')
export class CloudControlPlaneController {
  constructor(
    private readonly cloud: TypeOrmCloudControlPlaneService,
    private readonly artifactPublishing: CloudArtifactPublishingService,
    private readonly context: RestTenantContextService,
  ) {}

  @Post('artifacts')
  async publishArtifact(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Body() body: {
      manifest: CloudManifest;
      source: { kind: 'agent'; value: SnapshotAgentSource } | { kind: 'agency'; value: SnapshotAgencySource };
      sourceVersion: string;
      bundle?: { encoding: 'base64'; bytes: string };
    },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write');
    if (body.manifest.target.kind === 'agency' && !body.bundle) {
      throw new BadRequestException('Agency cloud artifacts require a harness bundle');
    }
    const bundleBytes = body.bundle ? decodeBundle(body.bundle) : undefined;
    return this.artifactPublishing.publish(tenant.tenantId, tenant.userId, { ...body, bundleBytes });
  }

  @Get('artifacts/:digest')
  async getArtifact(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('digest') digest: string,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read');
    return this.artifactPublishing.get(tenant.tenantId, digest);
  }

  @Post('artifacts/:digest/review')
  async reviewArtifact(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('digest') digest: string,
    @Body() body: { status: 'approved' | 'rejected' | 'quarantined'; reason: string },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write');
    return this.artifactPublishing.review(tenant.tenantId, tenant.userId, digest, body.status, body.reason);
  }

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

  @Get('deployments/:id/revisions') async revisions(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read');
    return this.cloud.listRevisions(tenant.tenantId, id);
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

  @Post('deployments/:id/test') async testDeployment(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Param('id') id: string,
    @Body() body: { projectId: string; input?: unknown },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write');
    return this.cloud.createRun(tenant.tenantId, tenant.userId, {
      deploymentId: id,
      idempotencyKey: idempotencyKey ?? `test:${crypto.randomUUID()}`,
      payload: { test: true, input: body.input ?? {} },
      projectId: body.projectId,
    });
  }

  @Get('runs')
  async listRuns(@Headers('authorization') auth?: string, @Headers('x-lilka-tenant-id') tenantId?: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read', 'runs:read');
    return this.cloud.listRuns(tenant.tenantId);
  }

  @Post('agencies/:agencyId/runs')
  async createAgencyRun(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Param('agencyId') agencyId: string,
    @Body() body: { projectId: string; payload: unknown },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'runs:create');
    return this.cloud.createAgencyRun(tenant.tenantId, tenant.userId, agencyId, {
      projectId: body.projectId,
      idempotencyKey: idempotencyKey ?? '',
      payload: body.payload,
    });
  }

  @Post('runs')
  async createRun(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() body: { deploymentId: string; projectId: string; input: unknown },
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'runs:create');
    return this.cloud.createRun(tenant.tenantId, tenant.userId, {
      deploymentId: body.deploymentId,
      idempotencyKey: idempotencyKey ?? '',
      payload: body.input,
      projectId: body.projectId,
    });
  }

  @Get('runs/:id')
  async getRun(@Headers('authorization') auth: string | undefined, @Headers('x-lilka-tenant-id') tenantId: string | undefined, @Param('id') id: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read', 'runs:read');
    await this.cloud.authorizeRun(tenant.tenantId, tenant.userId, id, false);
    return this.cloud.getRun(tenant.tenantId, id);
  }

  @Post('runs/:id/cancel')
  async cancel(@Headers('authorization') auth: string | undefined, @Headers('x-lilka-tenant-id') tenantId: string | undefined, @Param('id') id: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:write', 'runs:cancel');
    await this.cloud.authorizeRun(tenant.tenantId, tenant.userId, id, true);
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
    return this.cloud.retryRun(tenant.tenantId, tenant.userId, id, idempotencyKey ?? '');
  }

  @Get('runs/:id/events')
  async events(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
    @Query('after') after?: string,
    @Query('limit') limit?: string,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read', 'runs:read');
    return this.cloud.listEvents(tenant.tenantId, id, after === undefined ? 0 : Number(after), limit === undefined ? 100 : Number(limit));
  }

  @Get('runs/:id/details') async details(
    @Headers('authorization') auth: string | undefined,
    @Headers('x-lilka-tenant-id') tenantId: string | undefined,
    @Param('id') id: string,
  ) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read', 'runs:read');
    return this.cloud.getRunDetails(tenant.tenantId, id);
  }

  @Get('runs/:id/artifacts')
  async artifacts(@Headers('authorization') auth: string | undefined, @Headers('x-lilka-tenant-id') tenantId: string | undefined, @Param('id') id: string) {
    const tenant = await this.context.require(auth, tenantId, 'resources:read', 'runs:read');
    return this.cloud.listArtifacts(tenant.tenantId, id);
  }
}

function decodeBundle(bundle: { encoding: 'base64'; bytes: string }): Uint8Array {
  if (bundle.encoding !== 'base64' || !bundle.bytes.trim()) throw new BadRequestException('Cloud harness bundle must be base64-encoded');
  const bytes = Buffer.from(bundle.bytes, 'base64');
  if (!bytes.length) throw new BadRequestException('Cloud harness bundle is empty');
  return bytes;
}
