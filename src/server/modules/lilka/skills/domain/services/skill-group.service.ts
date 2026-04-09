import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SkillGroupEntity } from '../entities/skill-group.entity';

@Injectable()
export class SkillGroupService {
  constructor(
    @InjectRepository(SkillGroupEntity)
    private readonly repository: Repository<SkillGroupEntity>,
  ) {}

  async findAll(): Promise<SkillGroupEntity[]> {
    return this.repository.find({ relations: ['skills'], order: { name: 'ASC' } });
  }

  async findById(id: string): Promise<SkillGroupEntity | null> {
    return this.repository.findOne({ where: { id }, relations: ['skills'] });
  }

  async create(data: { name: string; description?: string; icon?: string }): Promise<SkillGroupEntity> {
    const existing = await this.repository.findOne({ where: { name: data.name } });
    if (existing) throw new Error(`Já existe um grupo com o nome "${data.name}"`);
    const group = this.repository.create(data);
    const saved = await this.repository.save(group);
    return this.findById(saved.id) as Promise<SkillGroupEntity>;
  }

  async update(data: { id: string; name?: string; description?: string; icon?: string }): Promise<SkillGroupEntity | null> {
    const { id, ...fields } = data;
    if (fields.name) {
      const existing = await this.repository.findOne({ where: { name: fields.name } });
      if (existing && existing.id !== id) throw new Error(`Já existe um grupo com o nome "${fields.name}"`);
    }
    const cleanFields: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) cleanFields[key] = value;
    }
    if (Object.keys(cleanFields).length > 0) {
      await this.repository.update(id, cleanFields);
    }
    return this.findById(id);
  }

  async delete(id: string): Promise<SkillGroupEntity | null> {
    const group = await this.findById(id);
    if (!group) return null;
    await this.repository.delete(id);
    return group;
  }
}
