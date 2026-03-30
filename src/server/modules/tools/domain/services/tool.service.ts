import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DeepPartial,
  DeleteResult,
  FindOptionsWhere,
  Repository,
} from 'typeorm';
import { ToolEntity } from '../entities/tool.entity';

@Injectable()
export class ToolService {
  constructor(
    @InjectRepository(ToolEntity)
    private readonly repository: Repository<ToolEntity>,
  ) {}

  async queryTools(filter?: FindOptionsWhere<ToolEntity>): Promise<ToolEntity[]> {
    return this.repository.find({ where: filter, relations: ['group'] });
  }

  async queryToolById(id: string): Promise<ToolEntity | null> {
    return this.repository.findOne({ where: { id }, relations: ['group'] });
  }

  async createTool(data: DeepPartial<ToolEntity>): Promise<ToolEntity> {
    const tool = this.repository.create(data);
    return this.repository.save(tool);
  }

  async updateTool(id: string, data: DeepPartial<ToolEntity>): Promise<ToolEntity | null> {
    await this.repository.update(id, data);
    return this.repository.findOne({ where: { id } });
  }

  async deleteTool(id: string): Promise<DeleteResult> {
    return this.repository.delete(id);
  }
}
