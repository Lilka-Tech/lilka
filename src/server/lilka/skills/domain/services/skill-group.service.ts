import { Injectable } from '@nestjs/common';
import { SkillGroupEntity } from '../entities/skill-group.entity';
import { SkillGroupRepository } from '../repositories/skill-group.repository';

@Injectable()
export class SkillGroupService {
  constructor(private readonly skillGroupRepository: SkillGroupRepository) {}

  async findAll(): Promise<SkillGroupEntity[]> {
    return this.skillGroupRepository.findAll();
  }

  async findById(id: string): Promise<SkillGroupEntity | null> {
    return this.skillGroupRepository.findById(id);
  }

  async create(data: {
    name: string;
    description?: string;
    icon?: string;
  }): Promise<SkillGroupEntity> {
    const existing = await this.skillGroupRepository.findByName(data.name);
    if (existing) throw new Error(`Já existe um grupo com o nome "${data.name}"`);
    const saved = await this.skillGroupRepository.create(data);
    return this.findById(saved.id) as Promise<SkillGroupEntity>;
  }

  async update(data: {
    id: string;
    name?: string;
    description?: string;
    icon?: string;
  }): Promise<SkillGroupEntity | null> {
    const { id, ...fields } = data;
    if (fields.name) {
      const existing = await this.skillGroupRepository.findByName(fields.name);
      if (existing && existing.id !== id)
        throw new Error(`Já existe um grupo com o nome "${fields.name}"`);
    }
    const cleanFields: { name?: string; description?: string; icon?: string } = {};
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) (cleanFields as Record<string, unknown>)[key] = value;
    }
    if (Object.keys(cleanFields).length > 0) {
      await this.skillGroupRepository.update(id, cleanFields);
    }
    return this.findById(id);
  }

  async delete(id: string): Promise<SkillGroupEntity | null> {
    const group = await this.findById(id);
    if (!group) return null;
    await this.skillGroupRepository.delete(id);
    return group;
  }
}
