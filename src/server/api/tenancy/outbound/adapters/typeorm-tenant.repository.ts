import { randomBytes } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { TenantEntity } from '../../domain/entities/tenant.entity';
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

  async createOrganization(userId: string, name: string): Promise<TenantEntity> {
    const normalized = name.trim();
    if (normalized.length < 2 || normalized.length > 120) throw new BadRequestException('Organization name must contain 2-120 characters');
    const slug = `${
      normalized
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 60) || 'org'
    }-${randomBytes(4).toString('hex')}`;
    return this.dataSource.transaction(async (manager) => {
      const tenant = await manager.getRepository(TenantEntity).save({
        name: normalized,
        slug,
        type: 'organization',
        status: 'active',
        personalOwnerId: null,
      });
      await manager.getRepository(TenantMemberEntity).save({ tenantId: tenant.id, userId, role: 'owner' });
      return tenant;
    });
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
}
