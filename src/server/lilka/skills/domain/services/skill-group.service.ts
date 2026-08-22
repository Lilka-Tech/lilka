import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { SkillGroupEntity } from '../entities/skill-group.entity';
import { SkillGroupRepository } from '../repositories/skill-group.repository';

@Injectable()
export class SkillGroupService {
  constructor(
    @InjectPinoLogger(SkillGroupService.name)
    private readonly logger: PinoLogger,
    private readonly skillGroupRepository: SkillGroupRepository,
  ) {}

  async findAll(): Promise<SkillGroupEntity[]> {
    this.logger.debug(`input=`);
    const result = await this.skillGroupRepository.findAll();
    this.logger.debug(`completed`);
    return result;
  }

  async findById(id: string): Promise<SkillGroupEntity | null> {
    this.logger.debug(`input=id="${id}"`);
    const result = await this.skillGroupRepository.findById(id);
    this.logger.debug(`completed`);
    return result;
  }

  async create(data: { name: string; description?: string; icon?: string }): Promise<SkillGroupEntity> {
    this.logger.debug(`input=name="${data.name}"`);
    const existing = await this.skillGroupRepository.findByName(data.name);
    if (existing) throw new Error(`Já existe um grupo com o nome "${data.name}"`);
    const saved = await this.skillGroupRepository.create(data);
    const result = await this.findById(saved.id);
    this.logger.debug(`completed`);
    return result as SkillGroupEntity;
  }

  async update(data: { id: string; name?: string; description?: string; icon?: string }): Promise<SkillGroupEntity | null> {
    this.logger.debug(`input=id="${data.id}"`);
    const { id, ...fields } = data;
    if (fields.name) {
      const existing = await this.skillGroupRepository.findByName(fields.name);
      if (existing && existing.id !== id) throw new Error(`Já existe um grupo com o nome "${fields.name}"`);
    }
    const cleanFields: { name?: string; description?: string; icon?: string } = {};
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) (cleanFields as Record<string, unknown>)[key] = value;
    }
    if (Object.keys(cleanFields).length > 0) {
      await this.skillGroupRepository.update(id, cleanFields);
    }
    const result = await this.findById(id);
    this.logger.debug(`completed`);
    return result;
  }

  async delete(id: string): Promise<SkillGroupEntity | null> {
    this.logger.debug(`input=id="${id}"`);
    const group = await this.findById(id);
    if (!group) {
      this.logger.debug(`completed`);
      return null;
    }
    await this.skillGroupRepository.delete(id);
    this.logger.debug(`completed`);
    return group;
  }
}
