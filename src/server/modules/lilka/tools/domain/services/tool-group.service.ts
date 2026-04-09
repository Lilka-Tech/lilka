import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ToolGroupEntity } from '../entities/tool-group.entity';

@Injectable()
export class ToolGroupService {
  constructor(
    @InjectRepository(ToolGroupEntity)
    private readonly repository: Repository<ToolGroupEntity>,
  ) {}

  async queryToolGroups(): Promise<ToolGroupEntity[]> {
    return this.repository.find({ relations: ['tools'], order: { name: 'ASC' } });
  }

  async findBySlug(slug: string): Promise<ToolGroupEntity | null> {
    return this.repository.findOne({ where: { slug }, relations: ['tools'] });
  }

  async createToolGroup(data: Partial<ToolGroupEntity>): Promise<ToolGroupEntity> {
    const group = this.repository.create(data);
    return this.repository.save(group);
  }
}
