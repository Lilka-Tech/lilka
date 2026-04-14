import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { SkillServiceContract } from '../../domain/contracts/skill-service.contract';
import type { SkillEntity } from '../../domain/entities/skill.entity';
import { CreateSkillUseCase } from '../../domain/use-cases/create-skill.use-case';
import { DeleteSkillUseCase } from '../../domain/use-cases/delete-skill.use-case';
import { QuerySkillByIdUseCase } from '../../domain/use-cases/query-skill-by-id.use-case';
import { QuerySkillsByIdsUseCase } from '../../domain/use-cases/query-skills-by-ids.use-case';
import { QuerySkillsUseCase } from '../../domain/use-cases/query-skills.use-case';
import { UpdateSkillUseCase } from '../../domain/use-cases/update-skill.use-case';

@Injectable()
export class SkillAdapter extends SkillServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly querySkillsUseCase: QuerySkillsUseCase,
    private readonly querySkillByIdUseCase: QuerySkillByIdUseCase,
    private readonly querySkillsByIdsUseCase: QuerySkillsByIdsUseCase,
    private readonly createSkillUseCase: CreateSkillUseCase,
    private readonly updateSkillUseCase: UpdateSkillUseCase,
    private readonly deleteSkillUseCase: DeleteSkillUseCase,
  ) {
    super();
  }

  async findAll(): Promise<SkillEntity[]> {
    this.logger.info('Fetching all skills via adapter');
    return this.querySkillsUseCase.execute();
  }

  async findById(id: string): Promise<SkillEntity | null> {
    this.logger.info({ id }, 'Fetching skill via adapter');
    return this.querySkillByIdUseCase.execute(id);
  }

  async findByIds(ids: string[]): Promise<SkillEntity[]> {
    this.logger.info({ count: ids.length }, 'Fetching skills via adapter');
    return this.querySkillsByIdsUseCase.execute(ids);
  }

  async findByGroup(groupId: string): Promise<SkillEntity[]> {
    this.logger.info({ groupId }, 'Fetching skills for group via adapter');
    return []; // Implementation pending
  }

  async create(data: Partial<SkillEntity>): Promise<SkillEntity> {
    this.logger.info('Creating skill via adapter');
    const result = await this.createSkillUseCase.execute(data as any);
    if (!result) {
      throw new Error('Skill creation returned no entity');
    }
    return result;
  }

  async update(id: string, data: Partial<SkillEntity>): Promise<SkillEntity> {
    this.logger.info({ id }, 'Updating skill via adapter');
    const result = await this.updateSkillUseCase.execute({ id, ...data } as any);
    if (!result) {
      throw new Error(`Skill ${id} update returned no entity`);
    }
    return result;
  }

  async delete(id: string): Promise<void> {
    this.logger.info({ id }, 'Deleting skill via adapter');
    await this.deleteSkillUseCase.execute(id);
  }
}
