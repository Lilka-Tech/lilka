import { randomUUID } from 'node:crypto';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { CloudAuditEventEntity, CloudKillSwitchEntity } from '../entities/operations.entity';

export type TenantKillSwitchScope = 'tenant' | 'deployment' | 'artifact';

@Injectable()
export class CloudKillSwitchService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(CloudKillSwitchEntity) private readonly switches: Repository<CloudKillSwitchEntity>,
    @InjectRepository(CloudAuditEventEntity) private readonly audit: Repository<CloudAuditEventEntity>,
  ) {}

  list(tenantId: string): Promise<CloudKillSwitchEntity[]> {
    return this.switches
      .createQueryBuilder('switch')
      .where('switch."scopeType" = :tenant AND switch."scopeId" = :tenantId', { tenant: 'tenant', tenantId })
      .orWhere(`switch."scopeType" = 'deployment' AND switch."scopeId" IN (SELECT id::text FROM cloud_deployment WHERE "tenantId" = :tenantId)`, { tenantId })
      .orWhere(
        `switch."scopeType" = 'artifact' AND switch."scopeId" IN (SELECT "artifactDigest" FROM cloud_deployment_revision WHERE "tenantId" = :tenantId)`,
        { tenantId },
      )
      .orderBy('switch."createdAt"', 'DESC')
      .getMany();
  }

  async activate(input: {
    tenantId: string;
    scopeType: TenantKillSwitchScope;
    scopeId: string;
    reason: string;
    ticket?: string;
    actorId: string;
  }): Promise<CloudKillSwitchEntity> {
    if (!input.reason.trim()) throw new BadRequestException('Kill switch reason is required');
    await this.assertOwned(input.tenantId, input.scopeType, input.scopeId);
    const item =
      (await this.switches.findOneBy({ scopeType: input.scopeType, scopeId: input.scopeId })) ??
      this.switches.create({ scopeType: input.scopeType, scopeId: input.scopeId });
    Object.assign(item, { reason: input.reason.trim(), ticket: input.ticket ?? null, actorId: input.actorId, expiresAt: null, liftedAt: null });
    const saved = await this.switches.save(item);
    await this.audit.save(
      this.audit.create({
        tenantId: input.tenantId,
        correlationId: randomUUID(),
        action: 'kill_switch.activated',
        actorId: input.actorId,
        details: { scopeType: input.scopeType, scopeId: input.scopeId, reason: input.reason, ticket: input.ticket },
      }),
    );
    return saved;
  }

  async lift(tenantId: string, id: string, actorId: string): Promise<CloudKillSwitchEntity> {
    const item = await this.switches.findOneBy({ id });
    if (!item) throw new NotFoundException('Kill switch not found');
    await this.assertOwned(tenantId, item.scopeType as TenantKillSwitchScope, item.scopeId);
    item.liftedAt = new Date();
    const saved = await this.switches.save(item);
    await this.audit.save(this.audit.create({ tenantId, correlationId: randomUUID(), action: 'kill_switch.lifted', actorId, details: { killSwitchId: id } }));
    return saved;
  }

  async assertExecutionAllowed(input: { tenantId: string; deploymentId: string; artifactDigest: string }): Promise<void> {
    const blocked = await this.switches.findOne({
      where: [
        { scopeType: 'global', scopeId: 'cloud-execution', liftedAt: IsNull() },
        { scopeType: 'tenant', scopeId: input.tenantId, liftedAt: IsNull() },
        { scopeType: 'deployment', scopeId: input.deploymentId, liftedAt: IsNull() },
        { scopeType: 'artifact', scopeId: input.artifactDigest, liftedAt: IsNull() },
      ],
    });
    if (blocked && (!blocked.expiresAt || blocked.expiresAt > new Date()))
      throw new ForbiddenException(`Cloud execution disabled by ${blocked.scopeType} kill switch`);
  }

  private async assertOwned(tenantId: string, scopeType: TenantKillSwitchScope, scopeId: string): Promise<void> {
    if (scopeType === 'tenant') {
      if (scopeId !== tenantId) throw new ForbiddenException('Cannot manage another tenant kill switch');
      return;
    }
    const rows =
      scopeType === 'deployment'
        ? await this.dataSource.query(`SELECT 1 FROM cloud_deployment WHERE id::text = $1 AND "tenantId" = $2`, [scopeId, tenantId])
        : await this.dataSource.query(`SELECT 1 FROM cloud_deployment_revision WHERE "artifactDigest" = $1 AND "tenantId" = $2`, [scopeId, tenantId]);
    if (!Array.isArray(rows) || !rows.length) throw new ForbiddenException('Kill switch scope does not belong to tenant');
  }
}
