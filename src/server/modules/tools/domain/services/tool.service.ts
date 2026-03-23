import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DeepPartial, DeleteResult, Repository } from 'typeorm';
import { ToolEntity } from '../entities/tool.entity';

@Injectable()
export class ToolService {
  constructor(
    @InjectRepository(ToolEntity)
    private readonly repository: Repository<ToolEntity>,
  ) {}

  async queryTools(filter?: Partial<ToolEntity>): Promise<ToolEntity[]> {
    return this.repository.find({ where: filter });
  }

  async queryToolById(id: string): Promise<ToolEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  async createTool(data: DeepPartial<ToolEntity>): Promise<ToolEntity> {
    const tool = this.repository.create(data);
    return this.repository.save(tool);
  }

  async deleteTool(id: string): Promise<DeleteResult> {
    return this.repository.delete(id);
  }
}
