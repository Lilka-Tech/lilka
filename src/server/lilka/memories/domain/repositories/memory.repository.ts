import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type FindOptionsWhere, type QueryDeepPartialEntity, Repository } from 'typeorm';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { MemoryEntryEntity } from '../entities/memory-entry.entity';
import { MemoryProfileEntity } from '../entities/memory-profile.entity';
import { MemoryScopeSettingEntity } from '../entities/memory-scope-setting.entity';

export type MemoryScope = {
  scopeType: MemoryScopeType;
  scopeId?: string | null;
};

export abstract class MemoryRepository {
  abstract queryMemories(input: Partial<MemoryScope> & { active?: boolean; query?: string; search?: string; take?: number }): Promise<MemoryEntryEntity[]>;
  abstract queryScopesWithActiveMemories(input?: { scopeTypes?: MemoryScopeType[]; take?: number }): Promise<Array<MemoryScope & { latestMemoryAt: Date }>>;
  abstract findMemoryById(id: UUID): Promise<MemoryEntryEntity | null>;
  abstract createMemory(data: Partial<MemoryEntryEntity>): Promise<MemoryEntryEntity>;
  abstract updateMemory(id: UUID, data: Partial<MemoryEntryEntity>): Promise<MemoryEntryEntity | null>;
  abstract deleteMemory(id: UUID): Promise<void>;
  
  abstract findProfile(scope: MemoryScope): Promise<MemoryProfileEntity | null>;
  abstract queryProfiles(input?: Partial<MemoryScope>): Promise<MemoryProfileEntity[]>;
  abstract upsertProfile(data: Partial<MemoryProfileEntity> & MemoryScope): Promise<MemoryProfileEntity>;
  
  abstract findScopeSetting(scope: MemoryScope): Promise<MemoryScopeSettingEntity | null>;
  abstract queryScopeSettings(input?: Partial<MemoryScope>): Promise<MemoryScopeSettingEntity[]>;
  abstract upsertScopeSetting(data: Partial<MemoryScopeSettingEntity> & MemoryScope): Promise<MemoryScopeSettingEntity>;
}
