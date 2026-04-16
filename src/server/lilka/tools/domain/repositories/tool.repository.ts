import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { DeepPartial, Repository } from 'typeorm';
import { ToolEntity } from '../entities/tool.entity';
import { ToolGroupEntity } from '../entities/tool-group.entity';

@Injectable()
export class ToolRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(ToolEntity)
    private readonly toolRepo: Repository<ToolEntity>,
    @InjectRepository(ToolGroupEntity)
    private readonly groupRepo: Repository<ToolGroupEntity>,
  ) {}

  // ----- Tools -----

  async findAll(): Promise<ToolEntity[]> {
    this.logger.info('input={}');
    const result = this.toolRepo.find({ relations: ['group'] });
    this.logger.info('completed');
    return result;
  }

  async findById(id: string): Promise<ToolEntity | null> {
    this.logger.info(`input=${id}`);
    const result = this.toolRepo.findOne({ where: { id: id as string }, relations: ['group'] });
    this.logger.info('completed');
    return result;
  }

  async findByName(name: string): Promise<ToolEntity[]> {
    this.logger.info(`input=${name}`);
    const result = this.toolRepo.find({ where: { name }, relations: ['group'] });
    this.logger.info('completed');
    return result;
  }

  async findByGroupId(groupId: string): Promise<ToolEntity[]> {
    this.logger.info(`input=${groupId}`);
    const result = this.toolRepo.find({ where: { group: { id: groupId as string } }, relations: ['group'] });
    this.logger.info('completed');
    return result;
  }

  async createTool(data: DeepPartial<ToolEntity>): Promise<ToolEntity> {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const result = this.toolRepo.save(this.toolRepo.create(data));
    this.logger.info('completed');
    return result;
  }

  async updateTool(id: string, data: DeepPartial<ToolEntity>): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id, data })}`);
    await this.toolRepo.update(id as string, data as Parameters<typeof this.toolRepo.update>[1]);
    this.logger.info('completed');
  }

  async findToolByIdBare(id: string): Promise<ToolEntity | null> {
    this.logger.info(`input=${id}`);
    const result = this.toolRepo.findOne({ where: { id: id as string } });
    this.logger.info('completed');
    return result;
  }

  async deleteTool(id: string): Promise<void> {
    this.logger.info(`input=${id}`);
    await this.toolRepo.delete(id as string);
    this.logger.info('completed');
  }

  // ----- Tool Groups -----

  async findAllGroups(): Promise<ToolGroupEntity[]> {
    this.logger.info('input={}');
    const result = this.groupRepo.find({ relations: ['tools'], order: { name: 'ASC' } });
    this.logger.info('completed');
    return result;
  }

  async findGroupBySlug(slug: string): Promise<ToolGroupEntity | null> {
    this.logger.info(`input=${slug}`);
    const result = this.groupRepo.findOne({ where: { slug }, relations: ['tools'] });
    this.logger.info('completed');
    return result;
  }

  async createGroup(data: Partial<ToolGroupEntity>): Promise<ToolGroupEntity> {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const result = this.groupRepo.save(this.groupRepo.create(data));
    this.logger.info('completed');
    return result;
  }
}
