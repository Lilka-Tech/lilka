import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PromptEntity } from '../../domain/entities/prompt.entity';
import { PromptRepository } from '../../domain/repositories/prompt.repository';

@Injectable()
export class PromptAdapter extends PromptRepository {
  constructor(
    @InjectRepository(PromptEntity)
    private readonly repository: Repository<PromptEntity>,
  ) {
    super();
  }

  async create(data: Partial<PromptEntity>): Promise<PromptEntity> {
    return this.repository.save(this.repository.create(data));
  }

  async findById(id: string): Promise<PromptEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  async findByProjectId(projectId: string): Promise<PromptEntity[]> {
    return this.repository.find({ where: { projectId } });
  }

  async update(id: string, data: Partial<PromptEntity>): Promise<PromptEntity> {
    await this.repository.update(id, data);
    return this.findById(id) as Promise<PromptEntity>;
  }

  async delete(id: string): Promise<void> {
    await this.repository.delete(id);
  }
}
