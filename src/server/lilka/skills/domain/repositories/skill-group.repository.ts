import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SkillGroupEntity } from '../entities/skill-group.entity';

export interface SkillGroupCreatePayload {
  name: string;
  description?: string;
  icon?: string;
}

export interface SkillGroupUpdatePayload {
  name?: string;
  description?: string;
  icon?: string;
}

@Injectable()
export class SkillGroupRepository {
  constructor(
    @InjectRepository(SkillGroupEntity)
    private readonly repo: Repository<SkillGroupEntity>,
  ) {}

  async findAll(): Promise<SkillGroupEntity[]> {
    return this.repo.find({ relations: ['skills'], order: { name: 'ASC' } });
  }

  async findById(id: string): Promise<SkillGroupEntity | null> {
    return this.repo.findOne({ where: { id }, relations: ['skills'] });
  }

  async findByName(name: string): Promise<SkillGroupEntity | null> {
    return this.repo.findOne({ where: { name } });
  }

  async create(data: SkillGroupCreatePayload): Promise<SkillGroupEntity> {
    return this.repo.save(this.repo.create(data));
  }

  async update(id: string, data: SkillGroupUpdatePayload): Promise<void> {
    await this.repo.update(id, data);
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id);
  }
}
