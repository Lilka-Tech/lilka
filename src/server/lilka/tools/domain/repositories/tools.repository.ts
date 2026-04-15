import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { DeepPartial, Repository } from 'typeorm';
import { ToolEntity } from '../entities/tool.entity';
import { ToolGroupEntity } from '../entities/tool-group.entity';

@Injectable()
export class ToolsRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(ToolEntity)
    private readonly toolRepo: Repository<ToolEntity>,
    @InjectRepository(ToolGroupEntity)
    private readonly groupRepo: Repository<ToolGroupEntity>,
  ) {
    this.logger.setContext(ToolsRepository.name);
  }

  // ----- Tools -----

  async findAll(): Promise<ToolEntity[]> {
    this.logger.info('Fetching all tools from DB');
    return this.toolRepo.find({ relations: ['group'] });
  }

  async findById(id: string): Promise<ToolEntity | null> {
    this.logger.info(`Fetching tool ${id} from DB`);
    return this.toolRepo.findOne({ where: { id }, relations: ['group'] });
  }

  async findByName(name: string): Promise<ToolEntity[]> {
    return this.toolRepo.find({ where: { name }, relations: ['group'] });
  }

  async findByGroupId(groupId: string): Promise<ToolEntity[]> {
    return this.toolRepo.find({ where: { group: { id: groupId } }, relations: ['group'] });
  }

  async createTool(data: DeepPartial<ToolEntity>): Promise<ToolEntity> {
    return this.toolRepo.save(this.toolRepo.create(data));
  }

  async updateTool(id: string, data: DeepPartial<ToolEntity>): Promise<void> {
    await this.toolRepo.update(id, data as Parameters<typeof this.toolRepo.update>[1]);
  }

  async findToolByIdBare(id: string): Promise<ToolEntity | null> {
    return this.toolRepo.findOne({ where: { id } });
  }

  async deleteTool(id: string): Promise<void> {
    await this.toolRepo.delete(id);
  }

  // ----- Tool Groups -----

  async findAllGroups(): Promise<ToolGroupEntity[]> {
    return this.groupRepo.find({ relations: ['tools'], order: { name: 'ASC' } });
  }

  async findGroupBySlug(slug: string): Promise<ToolGroupEntity | null> {
    return this.groupRepo.findOne({ where: { slug }, relations: ['tools'] });
  }

  async createGroup(data: Partial<ToolGroupEntity>): Promise<ToolGroupEntity> {
    return this.groupRepo.save(this.groupRepo.create(data));
  }
}
