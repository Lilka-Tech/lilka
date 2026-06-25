import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SkillEntity } from '../entities/skill.entity';
import { SkillGroupEntity } from '../entities/skill-group.entity';
import type { SkillGroupCreatePayload, SkillGroupUpdatePayload } from '../types/skill.types';

export type { SkillGroupCreatePayload, SkillGroupUpdatePayload };

export type SkillGroupWithSkills = SkillGroupEntity & { skills: SkillEntity[] };

export abstract class SkillGroupRepository {
  abstract findAll(): Promise<Array<SkillGroupEntity & { skills: SkillEntity[] }>>;
  abstract findById(id: string): Promise<(SkillGroupEntity & { skills: SkillEntity[] }) | null>;
  abstract findByName(name: string): Promise<SkillGroupEntity | null>;
  abstract create(data: SkillGroupCreatePayload): Promise<SkillGroupEntity>;
  abstract update(id: string, data: SkillGroupUpdatePayload): Promise<void>;
  abstract delete(id: string): Promise<void>;
}
