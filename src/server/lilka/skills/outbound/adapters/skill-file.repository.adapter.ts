import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { SkillFileEntity } from '../../domain/entities/skill-file.entity';
import { SkillFileRepository } from '../../domain/repositories/skill-file.repository';
import { SkillFilePathPolicy } from '../../domain/services/skill-file-path.policy';

@Injectable()
export class SkillFileRepositoryAdapter implements SkillFileRepository {
  constructor(
    @InjectRepository(SkillFileEntity)
    private readonly repo: Repository<SkillFileEntity>,
  ) {}

  async findBySkillId(skillId: string) {
    const files = await this.repo.find({ where: { skill: { id: skillId as string } } });
    return SkillFilePathPolicy.filterSkillFiles(files);
  }

  findById(id: string) {
    return this.repo.findOne({ where: { id: id as UUID }, relations: ['skill'] });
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
