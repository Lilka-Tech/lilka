import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DeleteResult, In, Repository } from 'typeorm';
import { SkillEntity } from '../entities/skill.entity';
import { PinoLogger } from 'nestjs-pino';
import { SkillDto } from '../dtos/skill.dto';
import z from 'zod';

@Injectable()
export class SkillRepositoryService {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(SkillEntity)
    private readonly repo: Repository<SkillEntity>,
  ) {}

  findAll() {
    this.logger.info('Fetching all skills from DB');
    return this.repo.find({ relations: ['files', 'group'] });
  }

  findById(id: string) {
    this.logger.info(`Fetching skill ${id} from DB`);
    return this.repo.findOne({ where: { id }, relations: ['files', 'group'] });
  }

  findByIds(ids: string[]) {
    if (ids.length === 0) return [];
    return this.repo.find({ where: { id: In(ids) }, relations: ['files', 'group'] });
  }

  findByName(name: string) {
    return this.repo.findOne({ where: { name }, relations: ['files', 'group'] });
  }

  async create(data: z.infer<typeof SkillDto.CreateInput>) {
    const skill = this.repo.create(data);
    return this.repo.save(skill);
  }

  async update(data: z.infer<typeof SkillDto.UpdateInput>) {
    const { id, name, description, groupId } = data;
    const fields: Record<string, unknown> = {};
    if (name !== undefined) fields.name = name;
    if (description !== undefined) fields.description = description;
    if (groupId !== undefined) fields.groupId = groupId;
    await this.repo.update(id, fields);
    return this.findById(id);
  }

  delete(id: string): Promise<DeleteResult> {
    return this.repo.delete(id as string);
  }
}
