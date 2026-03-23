import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DeleteResult, Repository } from 'typeorm';
import { CreateSkillInput, UpdateSkillInput } from '../../inbound/dtos/skill.dtos';
import { SkillEntity } from '../entities/skill.entity';

@Injectable()
export class SkillRepositoryService {
  constructor(
    @InjectRepository(SkillEntity)
    private readonly repo: Repository<SkillEntity>,
  ) {}

  findAll() {
    return this.repo.find();
  }

  findById(id: string) {
    return this.repo.findOne({ where: { id } });
  }

  findByName(name: string) {
    return this.repo.findOne({ where: { name } });
  }

  async create(data: CreateSkillInput) {
    const skill = this.repo.create(data);
    return this.repo.save(skill);
  }

  async update(data: UpdateSkillInput) {
    await this.repo.update(data.id, data);
    return this.findById(data.id);
  }

  delete(id: string): Promise<DeleteResult> {
    return this.repo.delete(id);
  }
}
