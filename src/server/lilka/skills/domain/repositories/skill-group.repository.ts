import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SkillEntity } from '../entities/skill.entity';
import { SkillGroupEntity } from '../entities/skill-group.entity';
import type { SkillGroupCreatePayload, SkillGroupUpdatePayload } from '../types/skill.types';

export type { SkillGroupCreatePayload, SkillGroupUpdatePayload };

export type SkillGroupWithSkills = SkillGroupEntity & { skills: SkillEntity[] };

@Injectable()
export class SkillGroupRepository {
  constructor(
    @InjectRepository(SkillGroupEntity)
    private readonly repo: Repository<SkillGroupEntity>,
    @InjectRepository(SkillEntity)
    private readonly skillRepo: Repository<SkillEntity>,
  ) {}

  async findAll(): Promise<Array<SkillGroupEntity & { skills: SkillEntity[] }>> {
    const groups = await this.repo.find({ order: { name: 'ASC' } });
    return Promise.all(
      groups.map(async (group) => {
        const skills = await this.skillRepo.find({ where: { groupId: group.id } });
        return Object.assign(group, { skills });
      }),
    );
  }

  async findById(id: string): Promise<(SkillGroupEntity & { skills: SkillEntity[] }) | null> {
    const group = await this.repo.findOne({ where: { id: id as string } });
    if (!group) return null;
    const skills = await this.skillRepo.find({ where: { groupId: group.id } });
    return Object.assign(group, { skills });
  }

  async findByName(name: string): Promise<SkillGroupEntity | null> {
    return this.repo.findOne({ where: { name } });
  }

  async create(data: SkillGroupCreatePayload): Promise<SkillGroupEntity> {
    return this.repo.save(this.repo.create(data));
  }

  async update(id: string, data: SkillGroupUpdatePayload): Promise<void> {
    await this.repo.update(id as string, data);
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id as string);
  }
}
