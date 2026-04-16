import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { DeleteResult, In, Repository } from 'typeorm';
import z from 'zod';
import { SkillDto } from '../dtos/skill.dto';
import { SkillEntity } from '../entities/skill.entity';

@Injectable()
export class SkillRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(SkillEntity)
    private readonly repo: Repository<SkillEntity>,
  ) {}

  findAll() {
    this.logger.info('input={}');
    const result = this.repo.find({ relations: ['files', 'group'] });
    this.logger.info('completed');
    return result;
  }

  findById(id: string) {
    this.logger.info(`input=${id}`);
    const result = this.repo.findOne({ where: { id }, relations: ['files', 'group'] });
    this.logger.info('completed');
    return result;
  }

  findByIds(ids: string[]) {
    this.logger.info(`input=${JSON.stringify(ids)}`);
    if (ids.length === 0) return [];
    const result = this.repo.find({ where: { id: In(ids) }, relations: ['files', 'group'] });
    this.logger.info('completed');
    return result;
  }

  findByName(name: string) {
    this.logger.info(`input=${name}`);
    const result = this.repo.findOne({ where: { name }, relations: ['files', 'group'] });
    this.logger.info('completed');
    return result;
  }

  async create(data: z.infer<typeof SkillDto.CreateInput>) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const skill = this.repo.create(data);
    const result = this.repo.save(skill);
    this.logger.info('completed');
    return result;
  }

  async update(data: z.infer<typeof SkillDto.UpdateInput>) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const { id, name, description, groupId } = data;
    const fields: Record<string, unknown> = {};
    if (name !== undefined) fields.name = name;
    if (description !== undefined) fields.description = description;
    if (groupId !== undefined) fields.groupId = groupId;
    await this.repo.update(id, fields);
    const result = await this.findById(id);
    this.logger.info('completed');
    return result;
  }

  delete(id: string): Promise<DeleteResult> {
    this.logger.info(`input=${id}`);
    const result = this.repo.delete(id as string);
    this.logger.info('completed');
    return result;
  }
}
