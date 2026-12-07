import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { CloudProjectAuthService } from '@/server/apps/coding-agents/cloud-tasks/domain/services/cloud-project-auth.service';
import { CloudRevisionTargetService } from '@/server/apps/coding-agents/cloud-tasks/domain/services/cloud-revision-target.service';
import { CloudRunDispatcher, DeploymentRevisionReader, TenantLimitReader } from '../cloud-ports';
import { WebhookDeliveryEntity } from '../entities/webhook-delivery.entity';
import { WebhookEndpointEntity } from '../entities/webhook-endpoint.entity';
import { PayloadMapperService } from './payload-mapper.service';
import { WebhookSecurityService } from './webhook-security.service';

export interface CreateWebhookEndpointCommand {
  tenantId: string;
  userId: string;
  deploymentRevisionId: string;
  projectId: string;
  provider?: 'generic' | 'datadog';
  mapping?: Record<string, string>;
}

@Injectable()
export class WebhookEndpointService {
  constructor(
    @InjectRepository(WebhookEndpointEntity) private readonly endpoints: Repository<WebhookEndpointEntity>,
    @InjectRepository(WebhookDeliveryEntity) private readonly deliveries: Repository<WebhookDeliveryEntity>,
    private readonly security: WebhookSecurityService,
    private readonly mapper: PayloadMapperService,
    private readonly deployments: DeploymentRevisionReader,
    private readonly limits: TenantLimitReader,
    private readonly dispatcher: CloudRunDispatcher,
    private readonly revisionTargets: CloudRevisionTargetService,
    private readonly projectAuth: CloudProjectAuthService,
  ) {}

  list(tenantId: string): Promise<WebhookEndpointEntity[]> {
    return this.endpoints.find({ where: { tenantId }, order: { createdAt: 'DESC' } });
  }

  async authorizeEndpoint(tenantId: string, userId: string, endpointId: string, write: boolean) {
    const endpoint = await this.requireEndpoint(tenantId, endpointId);
    if (!endpoint.projectId) throw new BadRequestException('Webhook endpoint is missing project binding');
    await this.projectAuth.assertRunProjectAccess(userId, endpoint.projectId, write ? 'editor' : 'viewer', tenantId);
  }

  async history(tenantId: string, endpointId: string, limit = 50) {
    await this.requireEndpoint(tenantId, endpointId);
    const deliveries = await this.deliveries.find({ where: { tenantId, endpointId }, order: { createdAt: 'DESC' }, take: Math.min(Math.max(limit, 1), 100) });
    return deliveries.map(({ payload: _payload, ...delivery }) => delivery);
  }

  async update(
    tenantId: string,
    id: string,
    input: { mapping?: Record<string, string>; callback?: { url: string; secretRef: string; allowedDomains: string[] } | null; retentionDays?: number },
  ): Promise<WebhookEndpointEntity> {
    await this.limits.assertCanUseWebhook(tenantId);
    const endpoint = await this.requireEndpoint(tenantId, id);
    if (input.mapping !== undefined) endpoint.mapping = input.mapping;
    if (input.callback !== undefined) endpoint.callback = input.callback;
    if (input.retentionDays !== undefined) {
      if (!Number.isInteger(input.retentionDays) || input.retentionDays < 1 || input.retentionDays > 365)
        throw new BadRequestException('retentionDays must be between 1 and 365');
      endpoint.retentionDays = input.retentionDays;
    }
    return this.endpoints.save(endpoint);
  }

  async rotate(tenantId: string, id: string, overlapSeconds = 0): Promise<{ endpoint: WebhookEndpointEntity; secret: string }> {
    await this.limits.assertCanUseWebhook(tenantId);
    const endpoint = await this.requireEndpoint(tenantId, id);
    if (!Number.isInteger(overlapSeconds) || overlapSeconds < 0 || overlapSeconds > 86_400)
      throw new BadRequestException('overlapSeconds must be between 0 and 86400');
    const secret = this.security.generateSecret();
    endpoint.previousSecretHash = overlapSeconds > 0 ? endpoint.secretHash : null;
    endpoint.previousSecretExpiresAt = overlapSeconds > 0 ? new Date(Date.now() + overlapSeconds * 1_000) : null;
    endpoint.secretHash = this.security.hashSecret(secret);
    return { endpoint: await this.endpoints.save(endpoint), secret };
  }

  async disable(tenantId: string, id: string): Promise<WebhookEndpointEntity> {
    const endpoint = await this.requireEndpoint(tenantId, id);
    endpoint.status = 'inactive';
    return this.endpoints.save(endpoint);
  }

  async preview(tenantId: string, id: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    await this.limits.assertCanUseWebhook(tenantId);
    const endpoint = await this.requireEndpoint(tenantId, id);
    return endpoint.provider === 'datadog' ? this.mapper.datadog(payload) : this.mapper.map(payload, endpoint.mapping);
  }

  async create(command: CreateWebhookEndpointCommand): Promise<{ endpoint: WebhookEndpointEntity; secret: string }> {
    await this.limits.assertCanCreateWebhook(command.tenantId);
    await this.projectAuth.assertRunProjectAccess(command.userId, command.projectId, 'editor', command.tenantId);
    if (!(await this.deployments.isActive(command.tenantId, command.deploymentRevisionId)))
      throw new BadRequestException('An active agency deployment revision is required');
    const agencyId = await this.revisionTargets.resolveAgencyId(command.tenantId, command.deploymentRevisionId);
    const secret = this.security.generateSecret();
    const endpoint = await this.endpoints.save(
      this.endpoints.create({
        tenantId: command.tenantId,
        publicId: randomUUID(),
        deploymentRevisionId: command.deploymentRevisionId,
        projectId: command.projectId,
        agencyId,
        provider: command.provider ?? 'generic',
        status: 'active',
        secretHash: this.security.hashSecret(secret),
        mapping: command.mapping ?? {},
        schema: null,
        callback: null,
        previousSecretHash: null,
        previousSecretExpiresAt: null,
      }),
    );
    return { endpoint, secret };
  }

  async ingest(
    publicId: string,
    secret: string,
    payload: Record<string, unknown>,
    externalEventId?: string,
  ): Promise<{ deliveryId: string; runId: string; correlationId: string; duplicate: boolean }> {
    const payloadBytes = Buffer.byteLength(JSON.stringify(payload));
    const maxPayloadBytes = Number(process.env.CLOUD_WEBHOOK_MAX_PAYLOAD_BYTES ?? 262_144);
    if (payloadBytes > maxPayloadBytes) throw new BadRequestException(`Webhook payload exceeds ${maxPayloadBytes} bytes`);
    const endpoint = await this.endpoints.findOneBy({ publicId, status: 'active' });
    if (!endpoint || endpoint.deletedAt) throw new NotFoundException('Webhook endpoint not found');
    if (!endpoint.projectId || !endpoint.agencyId) throw new BadRequestException('Webhook endpoint is missing project binding; recreate the endpoint');
    await this.projectAuth.assertProjectInTenant(endpoint.tenantId, endpoint.projectId);
    await this.limits.assertCanUseWebhook(endpoint.tenantId);
    const previousValid = Boolean(
      endpoint.previousSecretHash &&
        endpoint.previousSecretExpiresAt &&
        endpoint.previousSecretExpiresAt > new Date() &&
        this.security.matchesSecret(secret, endpoint.previousSecretHash),
    );
    if (!this.security.matchesSecret(secret, endpoint.secretHash) && !previousValid) throw new UnauthorizedException('Invalid webhook credential');

    const idempotencyKey = externalEventId || this.security.hashSecret(JSON.stringify(payload));
    const existing = await this.deliveries.findOneBy({ endpointId: endpoint.id, idempotencyKey });
    if (existing?.runId) return { deliveryId: existing.id, runId: existing.runId, correlationId: existing.correlationId, duplicate: true };
    const correlationId = randomUUID();
    const canonicalInput = endpoint.provider === 'datadog' ? this.mapper.datadog(payload) : this.mapper.map(payload, endpoint.mapping);
    let delivery: WebhookDeliveryEntity;
    try {
      delivery = await this.deliveries.save(
        this.deliveries.create({
          tenantId: endpoint.tenantId,
          endpointId: endpoint.id,
          correlationId,
          idempotencyKey,
          payload,
          canonicalInput,
          status: 'accepted',
        }),
      );
    } catch (error) {
      if (!(error instanceof QueryFailedError)) throw error;
      const duplicate = await this.deliveries.findOneBy({ endpointId: endpoint.id, idempotencyKey });
      if (!duplicate?.runId) throw error;
      return { deliveryId: duplicate.id, runId: duplicate.runId, correlationId: duplicate.correlationId, duplicate: true };
    }
    const { runId } = await this.dispatcher.enqueue({
      tenantId: endpoint.tenantId,
      deploymentRevisionId: endpoint.deploymentRevisionId,
      deliveryId: delivery.id,
      correlationId,
      input: canonicalInput,
      projectId: endpoint.projectId,
      agencyId: endpoint.agencyId,
    });
    delivery.runId = runId;
    delivery.status = 'dispatched';
    await this.deliveries.save(delivery);
    return { deliveryId: delivery.id, runId, correlationId, duplicate: false };
  }

  private async requireEndpoint(tenantId: string, id: string): Promise<WebhookEndpointEntity> {
    const endpoint = await this.endpoints.findOneBy({ id, tenantId });
    if (!endpoint || endpoint.deletedAt) throw new NotFoundException('Webhook endpoint not found');
    return endpoint;
  }
}
