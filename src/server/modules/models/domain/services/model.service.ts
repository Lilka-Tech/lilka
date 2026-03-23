import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DeleteResult, Repository } from 'typeorm';
import { CreateModelInput, UpdateModelInput } from '../../inbound/dtos/model.dtos';
import { ModelEntity } from '../entities/model.entity';

@Injectable()
export class ModelService {
  constructor(
    @InjectRepository(ModelEntity)
    private readonly repository: Repository<ModelEntity>,
  ) {}

  async queryModels(): Promise<ModelEntity[]> {
    return this.repository.find({ relations: ['provider'] });
  }

  async queryModelById(id: string): Promise<ModelEntity | null> {
    return this.repository.findOne({ where: { id }, relations: ['provider'] });
  }

  async queryModelsByProvider(providerId: string): Promise<ModelEntity[]> {
    return this.repository.find({ where: { provider: { id: providerId } } });
  }

  async createModel(data: CreateModelInput): Promise<ModelEntity> {
    const model = this.repository.create({
      provider: { id: data.providerId } as unknown as ModelEntity['provider'],
      name: data.name,
      supportsTools: data.supportsTools ?? true,
      supportsStreaming: data.supportsStreaming ?? true,
      contextWindow: data.contextWindow,
    });

    return this.repository.save(model);
  }

  async updateModel(id: string, data: UpdateModelInput): Promise<ModelEntity | null> {
    await this.repository.update(id, data);
    return this.queryModelById(id);
  }

  async deleteModel(id: string): Promise<DeleteResult> {
    return this.repository.delete(id);
  }
}
