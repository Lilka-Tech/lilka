import { Injectable, Logger } from '@nestjs/common';
import { SkillServiceContract } from '../../domain/contracts/skill-service.contract';
import type { SkillEntity } from '../../domain/entities/skill.entity';
import { SkillService } from '../../domain/services/skill.service';

@Injectable()
export class SkillAdapter extends SkillServiceContract {
  private readonly logger = new Logger(SkillAdapter.name);

  constructor(private readonly skillService: SkillService) {
    super();
  }

  async findAll(): Promise<SkillEntity[]> {
    this.logger.log('Fetching all skills via adapter');
    return this.skillService.findAll();
  }

  async findById(id: string): Promise<SkillEntity | null> {
    this.logger.log(`Fetching skill ${id} via adapter`);
    return this.skillService.findById(id);
  }

  async findByIds(ids: string[]): Promise<SkillEntity[]> {
    this.logger.log(`Fetching skills ${ids.length} via adapter`);
    return this.skillService.findByIds(ids);
  }

  async findByGroup(_groupId: string): Promise<SkillEntity[]> {
    this.logger.log(`Fetching skills for group ${_groupId} via adapter`);
    return []; // Implementation pending in service
  }

  async create(data: Partial<SkillEntity>): Promise<SkillEntity> {
    this.logger.log('Creating skill via adapter');
    const result = await this.skillService.create(data as any);
    if (!result) {
      throw new Error('Skill creation returned no entity');
    }
    return result;
  }

  async update(id: string, data: Partial<SkillEntity>): Promise<SkillEntity> {
    this.logger.log(`Updating skill ${id} via adapter`);
    const result = await this.skillService.update({ id, ...data } as any);
    if (!result) {
      throw new Error(`Skill ${id} update returned no entity`);
    }
    return result;
  }

  async delete(id: string): Promise<void> {
    this.logger.log(`Deleting skill ${id} via adapter`);
    await this.skillService.delete(id);
  }
}
