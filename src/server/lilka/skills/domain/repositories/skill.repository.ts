import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeleteResult, In, Repository } from 'typeorm';
import z from 'zod';
import { SkillEntity } from '../entities/skill.entity';
import { SkillFileEntity } from '../entities/skill-file.entity';
import { SkillFilePathPolicy } from '../services/skill-file-path.policy';
import { SkillDto, type SkillUpdateData } from '../types/skill.types';

export type SkillWithFiles = SkillEntity & { files: SkillFileEntity[] };

export abstract class SkillRepository {
  abstract findAll(): Promise<SkillWithFiles[]>;
  abstract findById(id: string): Promise<SkillWithFiles | null>;
  abstract findByIds(ids: string[]): Promise<SkillWithFiles[]>;
  abstract findByName(name: string): Promise<SkillWithFiles | null>;
  abstract create(data: z.infer<typeof SkillDto.CreateInput>): Promise<SkillEntity>;
  abstract update(data: SkillUpdateData): Promise<SkillWithFiles | null>;
  abstract delete(id: string): Promise<DeleteResult>;
  abstract findByIdWithGroup(id: string): Promise<SkillEntity | null>;
  abstract findFilesBySkillId(skillId: string): Promise<SkillFileEntity[]>;
}
