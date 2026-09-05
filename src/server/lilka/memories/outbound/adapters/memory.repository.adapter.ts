import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type FindOptionsWhere, type QueryDeepPartialEntity, Repository } from 'typeorm';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { MemoryEntryEntity } from '../../domain/entities/memory-entry.entity';
import { MemoryProfileEntity } from '../../domain/entities/memory-profile.entity';
import { MemoryScopeSettingEntity } from '../../domain/entities/memory-scope-setting.entity';
import { MemoryRepository, MemoryScope } from '../../domain/repositories/memory.repository';

@Injectable()
export class MemoryRepositoryAdapter implements MemoryRepository {
  constructor(
    @InjectRepository(MemoryEntryEntity)
    private readonly memoryRepo: Repository<MemoryEntryEntity>,
    @InjectRepository(MemoryProfileEntity)
    private readonly profileRepo: Repository<MemoryProfileEntity>,
    @InjectRepository(MemoryScopeSettingEntity)
    private readonly settingRepo: Repository<MemoryScopeSettingEntity>,
  ) {}

  queryMemories(input: Partial<MemoryScope> & { active?: boolean; query?: string; search?: string; take?: number }): Promise<MemoryEntryEntity[]> {
    const searchTerm = input.query ?? input.search;
    const query = this.memoryRepo
      .createQueryBuilder('memory')
      .where(input.scopeType ? 'memory.scopeType = :scopeType' : '1 = 1', { scopeType: input.scopeType })
      .andWhere(
        input.scopeId === undefined ? '1 = 1' : input.scopeId === null ? 'memory.scopeId IS NULL' : 'memory.scopeId = :scopeId',
        input.scopeId === null ? {} : { scopeId: input.scopeId },
      )
      .andWhere(input.active === undefined ? '1 = 1' : 'memory.active = :active', { active: input.active })
      .andWhere(searchTerm ? '(memory.title LIKE :query OR memory.content LIKE :query)' : '1 = 1', { query: `%${searchTerm}%` })
      .orderBy('memory.updatedAt', 'DESC');

    if (input.take) query.take(input.take);
    return query.getMany();
  }

  async queryScopesWithActiveMemories(input?: { scopeTypes?: MemoryScopeType[]; take?: number }): Promise<Array<MemoryScope & { latestMemoryAt: Date }>> {
    const query = this.memoryRepo
      .createQueryBuilder('memory')
      .select('memory.scopeType', 'scopeType')
      .addSelect('memory.scopeId', 'scopeId')
      .addSelect('MAX(memory.updatedAt)', 'latestMemoryAt')
      .where('memory.active = :active', { active: true })
      .andWhere(input?.scopeTypes?.length ? 'memory.scopeType IN (:...scopeTypes)' : '1 = 1', { scopeTypes: input?.scopeTypes ?? [] })
      .groupBy('memory.scopeType')
      .addGroupBy('memory.scopeId')
      .orderBy('MAX(memory.updatedAt)', 'DESC');

    if (input?.take) query.take(input.take);

    const rows = await query.getRawMany<{ scopeType: MemoryScopeType; scopeId: UUID | null; latestMemoryAt: string }>();
    return rows.map((row) => ({
      scopeType: row.scopeType,
      scopeId: row.scopeId ?? null,
      latestMemoryAt: new Date(row.latestMemoryAt),
    }));
  }

  findMemoryById(id: UUID): Promise<MemoryEntryEntity | null> {
    return this.memoryRepo.findOne({ where: { id } });
  }

  createMemory(data: Partial<MemoryEntryEntity>): Promise<MemoryEntryEntity> {
    return this.memoryRepo.save(this.memoryRepo.create(data));
  }

  async updateMemory(id: UUID, data: Partial<MemoryEntryEntity>): Promise<MemoryEntryEntity | null> {
    const existing = await this.findMemoryById(id);
    if (!existing) return null;
    return this.memoryRepo.save({ ...existing, ...data, id });
  }

  async deleteMemory(id: UUID): Promise<void> {
    const existing = await this.findMemoryById(id);
    if (existing) await this.memoryRepo.remove(existing);
  }

  findProfile(scope: MemoryScope): Promise<MemoryProfileEntity | null> {
    return this.profileRepo.findOne({
      where: { scopeType: scope.scopeType, scopeId: scope.scopeId ?? null } as FindOptionsWhere<MemoryProfileEntity>,
    });
  }

  queryProfiles(input?: Partial<MemoryScope>): Promise<MemoryProfileEntity[]> {
    return this.profileRepo.find({
      where: {
        ...(input?.scopeType ? { scopeType: input.scopeType } : {}),
        ...(input?.scopeId !== undefined ? { scopeId: input.scopeId ?? null } : {}),
      } as FindOptionsWhere<MemoryProfileEntity>,
      order: { updatedAt: 'DESC' },
    });
  }

  async upsertProfile(data: Partial<MemoryProfileEntity> & MemoryScope): Promise<MemoryProfileEntity> {
    const existing = await this.findProfile(data);
    if (existing) {
      await this.profileRepo.update(existing.id, {
        scopeType: existing.scopeType,
        scopeId: existing.scopeId,
        content: data.content ?? existing.content,
        active: data.active ?? existing.active,
        source: data.source === undefined ? existing.source : data.source,
        updatedBy: data.updatedBy === undefined ? existing.updatedBy : data.updatedBy,
        version: existing.version + 1,
      } as QueryDeepPartialEntity<MemoryProfileEntity>);
      return (await this.profileRepo.findOneBy({ id: existing.id })) as MemoryProfileEntity;
    }
    return this.profileRepo.save(this.profileRepo.create({ ...data, scopeId: data.scopeId ?? null, content: data.content ?? '', active: data.active ?? true }));
  }

  findScopeSetting(scope: MemoryScope): Promise<MemoryScopeSettingEntity | null> {
    return this.settingRepo.findOne({
      where: { scopeType: scope.scopeType, scopeId: scope.scopeId ?? null } as FindOptionsWhere<MemoryScopeSettingEntity>,
    });
  }

  queryScopeSettings(input?: Partial<MemoryScope>): Promise<MemoryScopeSettingEntity[]> {
    return this.settingRepo.find({
      where: {
        ...(input?.scopeType ? { scopeType: input.scopeType } : {}),
        ...(input?.scopeId !== undefined ? { scopeId: input.scopeId ?? null } : {}),
      } as FindOptionsWhere<MemoryScopeSettingEntity>,
      order: { updatedAt: 'DESC' },
    });
  }

  async upsertScopeSetting(data: Partial<MemoryScopeSettingEntity> & MemoryScope): Promise<MemoryScopeSettingEntity> {
    const existing = await this.findScopeSetting(data);
    if (existing) {
      await this.settingRepo.update(existing.id, data as QueryDeepPartialEntity<MemoryScopeSettingEntity>);
      return (await this.findScopeSetting(data)) as MemoryScopeSettingEntity;
    }
    return this.settingRepo.save(this.settingRepo.create({ ...data, scopeId: data.scopeId ?? null }));
  }
}
