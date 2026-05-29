import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type FindOptionsWhere, type QueryDeepPartialEntity, Repository } from 'typeorm';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { MemoryEntryEntity } from '../entities/memory-entry.entity';
import { MemoryScopeSettingEntity } from '../entities/memory-scope-setting.entity';

export type MemoryScope = {
  scopeType: MemoryScopeType;
  scopeId?: string | null;
};

@Injectable()
export class MemoryRepository {
  constructor(
    @InjectRepository(MemoryEntryEntity)
    private readonly memoryRepo: Repository<MemoryEntryEntity>,
    @InjectRepository(MemoryScopeSettingEntity)
    private readonly settingRepo: Repository<MemoryScopeSettingEntity>,
  ) {}

  queryMemories(input: MemoryScope & { active?: boolean; query?: string; take?: number }): Promise<MemoryEntryEntity[]> {
    return this.memoryRepo
      .createQueryBuilder('memory')
      .leftJoinAndSelect('memory.memoryStrategy', 'memoryStrategy')
      .where('memory.scopeType = :scopeType', { scopeType: input.scopeType })
      .andWhere(input.scopeId === null || input.scopeId === undefined ? 'memory.scopeId IS NULL' : 'memory.scopeId = :scopeId', { scopeId: input.scopeId })
      .andWhere(input.active === undefined ? '1 = 1' : 'memory.active = :active', { active: input.active })
      .andWhere(input.query ? '(memory.title LIKE :query OR memory.content LIKE :query)' : '1 = 1', { query: `%${input.query}%` })
      .orderBy('memory.updatedAt', 'DESC')
      .take(input.take ?? 50)
      .getMany();
  }

  findMemoryById(id: UUID): Promise<MemoryEntryEntity | null> {
    return this.memoryRepo.findOne({ where: { id }, relations: ['memoryStrategy'] });
  }

  createMemory(data: Partial<MemoryEntryEntity>): Promise<MemoryEntryEntity> {
    return this.memoryRepo.save(this.memoryRepo.create(data));
  }

  async updateMemory(id: UUID, data: Partial<MemoryEntryEntity>): Promise<MemoryEntryEntity | null> {
    await this.memoryRepo.update(id, data as QueryDeepPartialEntity<MemoryEntryEntity>);
    return this.findMemoryById(id);
  }

  findScopeSetting(scope: MemoryScope): Promise<MemoryScopeSettingEntity | null> {
    return this.settingRepo.findOne({
      where: { scopeType: scope.scopeType, scopeId: scope.scopeId ?? null } as FindOptionsWhere<MemoryScopeSettingEntity>,
      relations: ['memoryStrategy'],
    });
  }

  queryScopeSettings(input?: Partial<MemoryScope>): Promise<MemoryScopeSettingEntity[]> {
    return this.settingRepo.find({
      where: {
        ...(input?.scopeType ? { scopeType: input.scopeType } : {}),
        ...(input?.scopeId !== undefined ? { scopeId: input.scopeId ?? null } : {}),
      } as FindOptionsWhere<MemoryScopeSettingEntity>,
      relations: ['memoryStrategy'],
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
