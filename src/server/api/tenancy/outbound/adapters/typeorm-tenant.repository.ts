import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { TenantEntity } from '../../domain/entities/tenant.entity';
import { TenantAuditEventEntity } from '../../domain/entities/tenant-audit-event.entity';
import { TenantInviteEntity } from '../../domain/entities/tenant-invite.entity';
import { TenantMemberEntity, type TenantRole } from '../../domain/entities/tenant-member.entity';
import { TenantRepository } from '../../domain/repositories/tenant.repository';

@Injectable()
export class TypeOrmTenantRepository extends TenantRepository {
  constructor(
    @InjectRepository(TenantEntity) private tenants: Repository<TenantEntity>,
    @InjectRepository(TenantMemberEntity) private members: Repository<TenantMemberEntity>,
    private dataSource: DataSource,
  ) {
    super();
  }

  async ensurePersonal(userId: string, displayName: string): Promise<TenantEntity> {
    const existing = await this.tenants.findOne({ where: { personalOwnerId: userId, type: 'personal' } });
    if (existing) return existing;
    try {
      return await this.dataSource.transaction(async (manager) => {
        const tenantRepo = manager.getRepository(TenantEntity);
        const memberRepo = manager.getRepository(TenantMemberEntity);
        const raced = await tenantRepo.findOne({ where: { personalOwnerId: userId, type: 'personal' } });
        if (raced) return raced;
        const tenant = await tenantRepo.save(
          tenantRepo.create({ name: `${displayName}'s workspace`, slug: `personal-${userId}`, type: 'personal', status: 'active', personalOwnerId: userId }),
        );
        await memberRepo.save(memberRepo.create({ tenantId: tenant.id, userId, role: 'owner' }));
        return tenant;
      });
    } catch (error) {
      if (error instanceof QueryFailedError) {
        const winner = await this.tenants.findOne({ where: { personalOwnerId: userId, type: 'personal' } });
        if (winner) return winner;
      }
      throw error;
    }
  }
  async listForUser(userId: string): Promise<Array<{ tenant: TenantEntity; role: TenantRole }>> {
    const memberships = await this.members.find({ where: { userId } });
    const result: Array<{ tenant: TenantEntity; role: TenantRole }> = [];
    for (const membership of memberships) {
      const tenant = await this.tenants.findOne({ where: { id: membership.tenantId } });
      if (tenant) result.push({ tenant, role: membership.role });
    }
    return result;
  }
  findMembership(tenantId: string, userId: string) {
    return this.members.findOne({ where: { tenantId, userId } });
  }
  findTenant(tenantId: string) {
    return this.tenants.findOne({ where: { id: tenantId } });
  }
  countOwners(tenantId: string) {
    return this.members.count({ where: { tenantId, role: 'owner' } });
  }
  async setRole(tenantId: string, actorUserId: string, userId: string, role: TenantRole) {
    await this.dataSource.transaction(async (manager) => {
      await this.lockTenant(manager, tenantId);
      const repo = manager.getRepository(TenantMemberEntity);
      const member = await repo.findOne({ where: { tenantId, userId } });
      if (!member) throw new NotFoundException('Tenant member not found');
      if (member.role === 'owner' && role !== 'owner' && (await repo.count({ where: { tenantId, role: 'owner' } })) <= 1)
        throw new BadRequestException('The last owner cannot be demoted');
      await repo.update(member.id, { role });
      await manager.getRepository(TenantAuditEventEntity).save({ tenantId, actorUserId, action: 'member.role_changed', details: { userId, role } });
    });
  }
  async removeMember(tenantId: string, actorUserId: string, userId: string) {
    await this.dataSource.transaction(async (manager) => {
      await this.lockTenant(manager, tenantId);
      const repo = manager.getRepository(TenantMemberEntity);
      const member = await repo.findOne({ where: { tenantId, userId } });
      if (!member) return;
      if (member.role === 'owner' && (await repo.count({ where: { tenantId, role: 'owner' } })) <= 1)
        throw new BadRequestException('The last owner cannot be removed');
      await repo.delete(member.id);
      await manager.getRepository(TenantAuditEventEntity).save({ tenantId, actorUserId, action: 'member.removed', details: { userId } });
    });
  }
  async transferOwnership(tenantId: string, actorUserId: string, nextOwnerId: string) {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(TenantMemberEntity);
      const current = await repo.findOne({ where: { tenantId, userId: actorUserId } });
      const next = await repo.findOne({ where: { tenantId, userId: nextOwnerId } });
      if (!current || current.role !== 'owner' || !next) throw new BadRequestException('Ownership transfer requires an owner and an existing member');
      await repo.update(current.id, { role: 'admin' });
      await repo.update(next.id, { role: 'owner' });
      await manager.getRepository(TenantAuditEventEntity).save({ tenantId, actorUserId, action: 'ownership.transferred', details: { nextOwnerId } });
    });
  }
  async createInvite(input: { tenantId: string; actorUserId: string; email: string; role: TenantRole; tokenHash: string; expiresAt: Date }) {
    await this.dataSource.getRepository(TenantInviteEntity).save({
      tenantId: input.tenantId,
      createdById: input.actorUserId,
      email: input.email.toLowerCase(),
      role: input.role,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      acceptedAt: null,
      revokedAt: null,
    });
    await this.audit(input.tenantId, input.actorUserId, 'member.invited', { email: input.email, role: input.role });
  }
  async acceptInvite(input: { tokenHash: string; userId: string; email: string; now: Date }) {
    return this.dataSource.transaction(async (manager) => {
      const invites = manager.getRepository(TenantInviteEntity);
      const invite = await invites.findOne({ where: { tokenHash: input.tokenHash } });
      if (!invite || invite.revokedAt || invite.acceptedAt || invite.expiresAt <= input.now || invite.email !== input.email.toLowerCase())
        throw new NotFoundException('Tenant invite is invalid or expired');
      const tenant = await manager.getRepository(TenantEntity).findOne({ where: { id: invite.tenantId, status: 'active' } });
      if (!tenant) throw new NotFoundException('Tenant invite is invalid or expired');
      const members = manager.getRepository(TenantMemberEntity);
      if (!(await members.findOne({ where: { tenantId: tenant.id, userId: input.userId } })))
        await members.save({ tenantId: tenant.id, userId: input.userId, role: invite.role });
      await invites.update(invite.id, { acceptedAt: input.now });
      await manager
        .getRepository(TenantAuditEventEntity)
        .save({ tenantId: tenant.id, actorUserId: input.userId, action: 'member.invite_accepted', details: null });
      return tenant;
    });
  }
  private async audit(tenantId: string, actorUserId: string, action: string, details: Record<string, unknown>) {
    await this.dataSource.getRepository(TenantAuditEventEntity).save({ tenantId, actorUserId, action, details });
  }
  private async lockTenant(manager: DataSource['manager'], tenantId: string) {
    if (this.dataSource.options.type === 'postgres') await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`tenant-members:${tenantId}`]);
  }
}
