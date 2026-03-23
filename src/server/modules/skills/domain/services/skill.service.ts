import { Injectable } from '@nestjs/common';
import { DeleteResult } from 'typeorm';
import { CreateSkillInput, UpdateSkillInput } from '../../inbound/dtos/skill.dtos';
import { SkillRepositoryService } from '../repositories/skill.repository';
import { SkillCliService } from './skill-cli.service';

@Injectable()
export class SkillService {
  constructor(
    private readonly repo: SkillRepositoryService,
    private readonly cli: SkillCliService,
  ) {}

  findAll() {
    return this.repo.findAll();
  }

  findById(id: string) {
    return this.repo.findById(id);
  }

  findByName(name: string) {
    return this.repo.findByName(name);
  }

  create(data: CreateSkillInput) {
    return this.repo.create(data);
  }

  update(data: UpdateSkillInput) {
    return this.repo.update(data);
  }

  delete(id: string): Promise<DeleteResult> {
    return this.repo.delete(id);
  }

  async deleteWithFile(id: string): Promise<void> {
    const skill = await this.repo.findById(id);
    if (!skill) return;

    await this.cli.remove(skill.name);
    await this.repo.delete(id);
  }

  async findOnline(query: string) {
    return this.cli.find(query);
  }

  async install(repo: string, skillName?: string) {
    await this.cli.install(repo, skillName);
  }
}
