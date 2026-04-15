import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { ProviderName } from '@/server/shared/domain/enums/provider-name.enum';
import { ProviderEntity } from '../entities/provider.entity';
import { PinoLogger } from 'nestjs-pino';

export interface ProviderCreatePayload {
  name: ProviderName;
  baseUrl: string;
  apiKey?: string;
}

export interface ProviderUpdatePayload {
  name?: ProviderName;
  baseUrl?: string;
  apiKey?: string;
}

@Injectable()
export class ProvidersRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(ProviderEntity)
    private readonly repo: Repository<ProviderEntity>,
  ) {
    this.logger.setContext(ProvidersRepository.name);}

  async findAll(): Promise<ProviderEntity[]> {
    return this.repo.find();
  }

  async findById(id: string): Promise<ProviderEntity | null> {
    this.logger.info(`Fetching provider ${id}`);
    return this.repo.findOne({ where: { id } });
  }

  async create(data: ProviderCreatePayload): Promise<ProviderEntity> {
    return this.repo.save(this.repo.create(data));
  }

  async update(id: string, data: ProviderUpdatePayload): Promise<void> {
    await this.repo.update(id, data);
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id);
  }
}
