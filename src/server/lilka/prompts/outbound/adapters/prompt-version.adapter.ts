import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PromptVersionEntity } from '../../domain/entities/prompt-version.entity';
import { PromptVersionRepository } from '../../domain/repositories/prompt-version.repository';

@Injectable()
export class PromptVersionAdapter extends PromptVersionRepository {
  constructor(
    @InjectRepository(PromptVersionEntity)
    private readonly repository: Repository<PromptVersionEntity>,
  ) {
    super();
  }

  async create(data: Partial<PromptVersionEntity>): Promise<PromptVersionEntity> {
    return this.repository.save(this.repository.create(data));
  }

  async findById(id: string): Promise<PromptVersionEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  async findByPromptId(promptId: string): Promise<PromptVersionEntity[]> {
    return this.repository.find({ where: { promptId } });
  }

  async findActiveByPromptId(promptId: string): Promise<PromptVersionEntity | null> {
    return this.repository.findOne({ where: { promptId, isActive: true } });
  }

  async update(id: string, data: Partial<PromptVersionEntity>): Promise<PromptVersionEntity> {
    await this.repository.update(id, data);
    return this.findById(id) as Promise<PromptVersionEntity>;
  }

  async delete(id: string): Promise<void> {
    await this.repository.delete(id);
  }

  async deleteByPromptId(promptId: string): Promise<void> {
    await this.repository.delete({ promptId });
  }
}
