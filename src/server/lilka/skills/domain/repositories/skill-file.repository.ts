import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SkillFileEntity } from '../entities/skill-file.entity';

@Injectable()
export class SkillFileRepositoryService {
  constructor(
    @InjectRepository(SkillFileEntity)
    private readonly repo: Repository<SkillFileEntity>,
  ) {}

  findBySkillId(skillId: string) {
    return this.repo.find({ where: { skill: { id: skillId as string } } });
  }

  findById(id: string) {
    return this.repo.findOne({ where: { id: id as string }, relations: ['skill'] });
  }

  async create(data: { path: string; content: string; skill: { id: string } }) {
    const file = this.repo.create(data);
    return this.repo.save(file);
  }

  async update(id: string, data: { path?: string; content?: string }) {
    await this.repo.update(id as string, data);
    return this.findById(id);
  }

  async delete(id: string) {
    return this.repo.delete(id as string);
  }

  async deleteBySkillId(skillId: string) {
    return this.repo.delete({ skill: { id: skillId as string } });
  }
}
