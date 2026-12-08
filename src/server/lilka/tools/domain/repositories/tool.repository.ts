import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial, Repository } from 'typeorm';
import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { ToolEntity } from '../entities/tool.entity';
import { ToolGroupEntity } from '../entities/tool-group.entity';

export type ToolGroupWithTools = ToolGroupEntity & { tools: ToolEntity[] };

@Injectable()
export class ToolRepository {
  constructor(
    @InjectPinoLogger(ToolRepository.name)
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
    this.logger.debug('completed');
    return result;
  }

  async findById(id: string): Promise<ToolEntity | null> {
    this.logger.debug(`input=${id}`);
    const result = this.toolRepo.findOne({ where: { id: id as string }, relations: ['group'] });
    this.logger.debug('completed');
    return result;
  }

  async findByName(name: string): Promise<ToolEntity[]> {
    this.logger.debug(`input=${name}`);
    const result = this.toolRepo.find({ where: { name }, relations: ['group'] });
    this.logger.debug('completed');
    return result;
  }

  async findByGroupId(groupId: string): Promise<ToolEntity[]> {
    this.logger.debug(`input=${groupId}`);
    const result = this.toolRepo.find({ where: { group: { id: groupId as string } }, relations: ['group'] });
    this.logger.debug('completed');
    return result;
  }

  async createTool(data: DeepPartial<ToolEntity>): Promise<ToolEntity> {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const result = await runSerializedRepositoryWrite(this.toolRepo, () => this.toolRepo.save(this.toolRepo.create(data)));
    this.logger.debug('completed');
    return result;
  }

  async updateTool(id: string, data: DeepPartial<ToolEntity>): Promise<void> {
    this.logger.debug(`input=${JSON.stringify({ id, data })}`);
    await runSerializedRepositoryWrite(this.toolRepo, () => this.toolRepo.update(id as string, data as Parameters<typeof this.toolRepo.update>[1]));
    this.logger.debug('completed');
  }

  async findToolByIdBare(id: string): Promise<ToolEntity | null> {
    this.logger.debug(`input=${id}`);
    const result = this.toolRepo.findOne({ where: { id: id as string } });
    this.logger.debug('completed');
    return result;
  }

  async deleteTool(id: string): Promise<void> {
    this.logger.debug(`input=${id}`);
    await runSerializedRepositoryWrite(this.toolRepo, () => this.toolRepo.delete(id as string));
    this.logger.debug('completed');
  }

  // ----- Tool Groups -----

  async findAllGroups(): Promise<Array<ToolGroupEntity & { tools: ToolEntity[] }>> {
    this.logger.info('input={}');
    const groups = await this.groupRepo.find({ order: { name: 'ASC' } });
    const hydrated = await Promise.all(
      groups.map(async (group) => {
        const tools = await this.toolRepo.find({ where: { groupId: group.id } });
        return Object.assign(group, { tools });
      }),
    );
    this.logger.debug('completed');
    return hydrated;
  }

  async findGroupBySlug(slug: string): Promise<(ToolGroupEntity & { tools: ToolEntity[] }) | null> {
    this.logger.debug(`input=${slug}`);
    const group = await this.groupRepo.findOne({ where: { slug } });
    if (!group) {
      this.logger.debug('completed');
      return null;
    }
    const tools = await this.toolRepo.find({ where: { groupId: group.id } });
    this.logger.debug('completed');
    return Object.assign(group, { tools });
  }

  async createGroup(data: Partial<ToolGroupEntity>): Promise<ToolGroupEntity> {
    this.logger.debug(`input=${JSON.stringify(data)}`);
    const result = await runSerializedRepositoryWrite(this.groupRepo, () => this.groupRepo.save(this.groupRepo.create(data)));
    this.logger.debug('completed');
    return result;
  }

  async deleteGroup(id: string): Promise<void> {
    this.logger.debug(`input=${id}`);
    await runSerializedRepositoryWrite(this.groupRepo, () => this.groupRepo.delete(id as string));
    this.logger.debug('completed');
  }

  async findOneByName(name: string): Promise<ToolEntity | null> {
    this.logger.debug(`input=${name}`);
    const result = await this.toolRepo.findOne({ where: { name } });
    this.logger.debug(`completed`);
    return result;
  }
}
