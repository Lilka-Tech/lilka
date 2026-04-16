import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ProviderEntity } from '../entities/provider.entity';
import type { ProviderCreatePayload } from '../types/provider-create-payload.type';
import type { ProviderUpdatePayload } from '../types/provider-update-payload.type';

@Injectable()
export class ProvidersRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(ProviderEntity)
    private readonly repo: Repository<ProviderEntity>,
  ) {}

  async findAll(): Promise<ProviderEntity[]> {
    this.logger.info('input={}');
    const result = this.repo.find();
    this.logger.info('completed');
    return result;
  }

  async findById(id: string): Promise<ProviderEntity | null> {
    this.logger.info(`input=${id}`);
    const result = this.repo.findOne({ where: { id: id as string } });
    this.logger.info('completed');
    return result;
  }

  async create(data: ProviderCreatePayload): Promise<ProviderEntity> {
    this.logger.info(`input=${JSON.stringify(data)}`);
    const result = this.repo.save(this.repo.create(data));
    this.logger.info('completed');
    return result;
  }

  async update(id: string, data: ProviderUpdatePayload): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id, data })}`);
    await this.repo.update(id as string, data);
    this.logger.info('completed');
  }

  async delete(id: string): Promise<void> {
    this.logger.info(`input=${id}`);
    await this.repo.delete(id as string);
    this.logger.info('completed');
  }
}
