import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { ModelEntity } from '../entities/model.entity';
import { PinoLogger } from 'nestjs-pino';

export interface ModelCreatePayload {
  providerId: string;
  name: string;
  supportsTools?: boolean;
  supportsStreaming?: boolean;
  contextWindow?: number;
}

export interface ModelUpdatePayload {
  name?: string;
  type?: string;
}

export interface ModelCapabilityPayload {
  openRouterId: string;
  inputModalities: string[];
  outputModalities: string[];
}

export interface ModelTransactionalRepository {
  findByProvider(providerId: string): Promise<ModelEntity[]>;
  createAndSave(data: ModelCreatePayload): Promise<ModelEntity>;
  deleteByIds(ids: string[]): Promise<void>;
}

@Injectable()
export class ModelsRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(ModelEntity)
    private readonly repo: Repository<ModelEntity>,
  ) {
    this.logger.setContext(ModelsRepository.name);}

  async findAll(): Promise<ModelEntity[]> {
    this.logger.info('Fetching all models');
    return this.repo.find({ relations: ['provider'] });
  }

  async findById(id: string): Promise<ModelEntity | null> {
    this.logger.info(`Fetching model by id: ${id}`);
    return this.repo.findOne({ where: { id }, relations: ['provider'] });
  }

  async findByProvider(providerId: string): Promise<ModelEntity[]> {
    return this.repo.find({ where: { provider: { id: providerId } } });
  }

  async findByIds(ids: string[]): Promise<ModelEntity[]> {
    if (ids.length === 0) return [];
    return this.repo.find({ where: { id: In(ids) }, relations: ['provider'] });
  }

  async create(data: ModelCreatePayload): Promise<ModelEntity> {
    const model = this.repo.create({
      provider: { id: data.providerId } as ModelEntity['provider'],
      name: data.name,
      supportsTools: data.supportsTools ?? true,
      supportsStreaming: data.supportsStreaming ?? true,
      contextWindow: data.contextWindow,
    });
    return this.repo.save(model);
  }

  async update(id: string, data: ModelUpdatePayload): Promise<void> {
    await this.repo.update(id, data);
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id);
  }

  async updateCapabilities(id: string, data: ModelCapabilityPayload): Promise<void> {
    await this.repo.update(id, {
      openRouterId: data.openRouterId,
      inputModalities: data.inputModalities,
      outputModalities: data.outputModalities,
    });
  }

  async runInTransaction<T>(fn: (txRepo: ModelTransactionalRepository) => Promise<T>): Promise<T> {
    return this.repo.manager.transaction(async (manager: EntityManager) => {
      const innerRepo = manager.getRepository(ModelEntity);
      const txRepo: ModelTransactionalRepository = {
        async findByProvider(providerId: string) {
          return innerRepo.find({ where: { provider: { id: providerId } } });
        },
        async createAndSave(data: ModelCreatePayload) {
          return innerRepo.save(
            innerRepo.create({
              provider: { id: data.providerId } as ModelEntity['provider'],
              name: data.name,
              supportsTools: data.supportsTools ?? true,
              supportsStreaming: data.supportsStreaming ?? true,
              contextWindow: data.contextWindow,
            }),
          );
        },
        async deleteByIds(ids: string[]) {
          if (ids.length === 0) return;
          await innerRepo.delete(ids);
        },
      };
      return fn(txRepo);
    });
  }
}
