import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { SkillFileEntity } from '../entities/skill-file.entity';
import { SkillFilePathPolicy } from '../services/skill-file-path.policy';

export abstract class SkillFileRepository {
  abstract findBySkillId(skillId: string): Promise<SkillFileEntity[]>;
  abstract findById(id: string): Promise<SkillFileEntity | null>;
  abstract create(data: { path: string; content: string; skill: { id: string } }): Promise<SkillFileEntity>;
  abstract update(id: string, data: { path?: string; content?: string }): Promise<SkillFileEntity | null>;
  abstract delete(id: string): Promise<import('typeorm').DeleteResult>;
  abstract deleteBySkillId(skillId: string): Promise<import('typeorm').DeleteResult>;
}
