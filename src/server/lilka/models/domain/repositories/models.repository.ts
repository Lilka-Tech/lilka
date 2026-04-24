import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { EntityManager, In, Repository } from 'typeorm';
import type { ModelCapabilityPayload, ModelCreatePayload, ModelTransactionalRepository, ModelUpdatePayload } from '../dtos/model.dto';
import { ModelEntity } from '../entities/model.entity';

@Injectable()
export class ModelsRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(ModelEntity)
    private readonly repo: Repository<ModelEntity>,
  ) {}

  async findAll(): Promise<ModelEntity[]> {
    this.logger.info('input={}');
    const result = this.repo.find({ relations: ['provider'] });
    this.logger.info('completed');
    return result;
  }

  async findById(id: string): Promise<ModelEntity | null> {
    this.logger.info(`input=${id}`);
    const result = this.repo.findOne({ where: { id: id as string }, relations: ['provider'] });
    this.logger.info('completed');
    return result;
  }

  async findByProvider(providerId: string): Promise<ModelEntity[]> {
    this.logger.info(`input=${providerId}`);
    const result = this.repo.find({ where: { provider: { id: providerId as string } } });
    this.logger.info('completed');
    return result;
  }

  async findByIds(ids: string[]): Promise<ModelEntity[]> {
    this.logger.info(`input=${JSON.stringify(ids)}`);
    if (ids.length === 0) return [];
    const result = this.repo.find({ where: { id: In(ids as string[]) }, relations: ['provider'] });
    this.logger.info('completed');
    return result;
  }

  async create(data: ModelCreatePayload): Promise<ModelEntity> {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const model = this.repo.create({
      provider: { id: data.providerId } as ModelEntity['provider'],
      name: data.name,
      supportsTools: data.supportsTools ?? true,
      supportsStreaming: data.supportsStreaming ?? true,
      contextWindow: data.contextWindow,
      pricePerMTokensIn: data.pricePerMTokensIn,
      pricePerMTokensOut: data.pricePerMTokensOut,
    });
    const result = this.repo.save(model);
    this.logger.info('completed');
    return result;
  }

  async update(id: string, data: ModelUpdatePayload): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id, data })}`);
    await this.repo.update(id as string, data);
    this.logger.info('completed');
  }

  async delete(id: string): Promise<void> {
    this.logger.info(`input=${id}`);
    await this.repo.delete(id as string);
    this.logger.info('completed');
  }

  async updateCapabilities(id: string, data: ModelCapabilityPayload): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id, data })}`);
    await this.repo.update(id as string, {
      openRouterId: data.openRouterId,
      inputModalities: data.inputModalities,
      outputModalities: data.outputModalities,
    });
    this.logger.info('completed');
  }

  async runInTransaction<T>(fn: (txRepo: ModelTransactionalRepository) => Promise<T>): Promise<T> {
    this.logger.info('input={fn}');
    const result = this.repo.manager.transaction(async (manager: EntityManager) => {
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
              pricePerMTokensIn: data.pricePerMTokensIn,
              pricePerMTokensOut: data.pricePerMTokensOut,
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
    this.logger.info('completed');
    return result;
  }

  async findByNameWithProvider(name: string): Promise<ModelEntity | null> {
    this.logger.info(`input=${name}`);
    const result = await this.repo.findOne({
      where: { name },
      relations: ['provider'],
    });
    this.logger.info(`completed`);
    return result;
  }
}
