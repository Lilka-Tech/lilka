import { Injectable, Logger } from '@nestjs/common';
import { Result, ResultHelper } from '@/server/shared/common/result.helper';
import { SkillServiceContract } from '../../domain/contracts/skill-service.contract';
import type { SkillEntity } from '../../domain/entities/skill.entity';
import { SkillService } from '../../domain/services/skill.service';

@Injectable()
export class SkillAdapter extends SkillServiceContract {
  private readonly logger = new Logger(SkillAdapter.name);

  constructor(private readonly skillService: SkillService) {
    super();
  }

  async findAll(): Promise<Result<SkillEntity[]>> {
    this.logger.log('Fetching all skills via adapter');
    return ResultHelper.wrap(this.skillService.findAll());
  }

  async findById(id: string): Promise<Result<SkillEntity>> {
    this.logger.log(`Fetching skill ${id} via adapter`);
    const skill = await this.skillService.findById(id);
    if (!skill) {
      return ResultHelper.fail(new Error(`Skill ${id} not found`));
    }
    return ResultHelper.ok(skill);
  }

  async findByIds(ids: string[]): Promise<Result<SkillEntity[]>> {
    this.logger.log(`Fetching skills ${ids.length} via adapter`);
    return ResultHelper.wrap(this.skillService.findByIds(ids));
  }

  async findByGroup(groupId: string): Promise<Result<SkillEntity[]>> {
    this.logger.log(`Fetching skills for group ${groupId} via adapter`);
    return ResultHelper.ok([]); // Implementation pending in service
  }

  async create(data: Partial<SkillEntity>): Promise<Result<SkillEntity>> {
    this.logger.log('Creating skill via adapter');
    return ResultHelper.wrap(this.skillService.create(data as any));
  }

  async update(id: string, data: Partial<SkillEntity>): Promise<Result<SkillEntity>> {
    this.logger.log(`Updating skill ${id} via adapter`);
    return ResultHelper.wrap(this.skillService.update({ id, ...data } as any));
  }

  async delete(id: string): Promise<Result<void>> {
    this.logger.log(`Deleting skill ${id} via adapter`);
    await this.skillService.delete(id);
    return ResultHelper.ok(undefined);
  }
}
