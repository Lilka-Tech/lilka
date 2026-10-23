import { DeleteResult } from 'typeorm';
import z from 'zod';
import { SkillEntity } from '../entities/skill.entity';
import { SkillFileEntity } from '../entities/skill-file.entity';
import { SkillDto, type SkillUpdateData } from '../types/skill.types';

export type SkillWithFiles = SkillEntity & { files: SkillFileEntity[] };

export interface SkillQueryScope {
  projectId?: string;
  includeGlobal?: boolean;
  includeReadOnly?: boolean;
}

export abstract class SkillRepository {
  abstract findAll(options?: SkillQueryScope): Promise<SkillWithFiles[]>;
  abstract findById(id: string): Promise<SkillWithFiles | null>;
  abstract findByIds(ids: string[]): Promise<SkillWithFiles[]>;
  abstract findByOriginProjectId(projectId: string): Promise<SkillWithFiles[]>;
  abstract findByScope(projectId: string | null): Promise<SkillWithFiles[]>;
  abstract findByName(name: string, projectId?: string | null, systemTemplate?: boolean): Promise<SkillWithFiles | null>;
  abstract create(data: z.infer<typeof SkillDto.CreateInput> & { originProjectId?: string | null; originCapabilityId?: string | null }): Promise<SkillEntity>;
  abstract update(data: SkillUpdateData): Promise<SkillWithFiles | null>;
  abstract delete(id: string): Promise<DeleteResult>;
  abstract findByIdWithGroup(id: string): Promise<SkillEntity | null>;
  abstract findFilesBySkillId(skillId: string): Promise<SkillFileEntity[]>;
}
