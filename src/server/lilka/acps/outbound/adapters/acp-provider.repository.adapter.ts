import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DeepPartial, In, QueryDeepPartialEntity, Repository } from 'typeorm';
import { summarizeToolArgs } from '@/server/shared/helpers/log-redaction.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { AcpProviderEntity } from '../../domain/entities/acp-provider.entity';
import { AcpProviderRepository } from '../../domain/repositories/acp-provider.repository';

@Injectable()
export class AcpProviderRepositoryAdapter implements AcpProviderRepository {
  constructor(
    @InjectRepository(AcpProviderEntity)
    private readonly repository: Repository<AcpProviderEntity>,
    @InjectPinoLogger(AcpProviderRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async findAll(): Promise<AcpProviderEntity[]> {
    this.logger.info('Querying all ACP providers');

    const providers = await this.repository.find({ order: { createdAt: 'DESC' } });

    this.logger.info(`Found ${providers.length} ACP providers`);

    return providers;
  }

  async findByIds(ids: UUID[]): Promise<AcpProviderEntity[]> {
    if (ids.length === 0) return [];
    return this.repository.find({ where: { id: In(ids) } });
  }

  async findById(id: UUID): Promise<AcpProviderEntity> {
    this.logger.info(`Querying ACP provider with id ${id}`);

    const provider = await this.repository.findOne({ where: { id } });

    if (!provider) {
      this.logger.info(`ACP provider with id ${id} not found`);
      throw new NotFoundException(`ACP provider with id ${id} not found`);
    }

    this.logger.info(`ACP provider with id ${id} found`);

    return provider;
  }

  async create(data: DeepPartial<AcpProviderEntity>): Promise<AcpProviderEntity> {
    this.logger.info(`Creating ACP provider with data ${summarizeToolArgs(data as Record<string, unknown>)}`);

    const result = await this.repository.save(data);

    this.logger.info(`ACP provider ${result.id} created`);

    return this.findById(result.id);
  }

  async update(id: UUID, data: DeepPartial<AcpProviderEntity>): Promise<AcpProviderEntity> {
    this.logger.info(`Updating ACP provider with id ${id}`);

    await this.repository.update(id, data as QueryDeepPartialEntity<AcpProviderEntity>);

    this.logger.info(`ACP provider ${id} updated`);

    return this.findById(id);
  }

  async findByRegistryId(registryId: string): Promise<AcpProviderEntity | null> {
    return (await this.repository.findOne({ where: { registryId } })) ?? null;
  }

  async delete(id: UUID): Promise<AcpProviderEntity> {
    this.logger.info(`Deleting ACP provider with id ${id}`);

    const provider = await this.findById(id);

    await this.repository.delete(id);

    this.logger.info(`ACP provider with id ${id} deleted`);

    return provider;
  }
}
