import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DeleteResult, In, Repository } from 'typeorm';
import { SkillEntity } from '../entities/skill.entity';
import { PinoLogger } from 'nestjs-pino';

interface SkillCreateData {
  name: string;
  description: string;
  /** @deprecated Only used by legacy migration path. */
  promptTemplate?: string;
  groupId?: string;
}

interface SkillUpdateData extends Omit<Partial<SkillCreateData>, 'groupId'> {
  id: string;
  groupId?: string | null;
}

@Injectable()
export class SkillRepositoryService {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(SkillEntity)
    private readonly repo: Repository<SkillEntity>,
  ) {
    this.logger.setContext(SkillRepositoryService.name);}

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

  async create(data: SkillCreateData) {
    const skill = this.repo.create(data);
    return this.repo.save(skill);
  }

  async update(data: SkillUpdateData) {
    const { id, name, description, promptTemplate, groupId } = data;
    const fields: Record<string, unknown> = {};
    if (name !== undefined) fields.name = name;
    if (description !== undefined) fields.description = description;
    if (promptTemplate !== undefined) fields.promptTemplate = promptTemplate;
    if (groupId !== undefined) fields.groupId = groupId;
    await this.repo.update(id, fields);
    return this.findById(id);
  }

  delete(id: string): Promise<DeleteResult> {
    return this.repo.delete(id);
  }
}
