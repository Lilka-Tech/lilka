import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { EntityManager, In, Repository } from 'typeorm';
import { ModelEntity } from '../entities/model.entity';
import type { ModelCapabilityPayload } from '../types/model-capability-payload.type';
import type { ModelCreatePayload } from '../types/model-create-payload.type';
import type { ModelTransactionalRepository } from '../types/model-transactional-repository.type';
import type { ModelUpdatePayload } from '../types/model-update-payload.type';

@Injectable()
export class ModelsRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(ModelEntity)
    private readonly repo: Repository<ModelEntity>,
  ) {
    this.logger.setContext(ModelsRepository.name);
  }

  async findAll(): Promise<ModelEntity[]> {
    this.logger.info('Fetching all models');
    return this.repo.find({ relations: ['provider'] });
  }

  async findById(id: string): Promise<ModelEntity | null> {
    this.logger.info(`Fetching model by id: ${id}`);
    return this.repo.findOne({ where: { id: id as string }, relations: ['provider'] });
  }

  async findByProvider(providerId: string): Promise<ModelEntity[]> {
    return this.repo.find({ where: { provider: { id: providerId as string } } });
  }

  async findByIds(ids: string[]): Promise<ModelEntity[]> {
    if (ids.length === 0) return [];
    return this.repo.find({ where: { id: In(ids as string[]) }, relations: ['provider'] });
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
    await this.repo.update(id as string, data);
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id as string);
  }

  async updateCapabilities(id: string, data: ModelCapabilityPayload): Promise<void> {
    await this.repo.update(id as string, {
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
          return innerRepo.find({ where: { provider: { id: providerId as string } } });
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
          await innerRepo.delete(ids as string[]);
        },
      };
      return fn(txRepo);
    });
  }
}
