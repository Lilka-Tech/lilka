import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ProviderEntity } from '../../domain/entities/provider.entity';
import { ProviderCreateData, ProvidersRepository, ProviderUpdatePayload } from '../../domain/repositories/providers.repository';
import { sanitizeProviderForLog } from '../../domain/services/provider-log-sanitizer.service';

@Injectable()
export class ProvidersRepositoryAdapter implements ProvidersRepository {
  constructor(
    @InjectPinoLogger(ProvidersRepository.name)
    private readonly logger: PinoLogger,
    @InjectRepository(ProviderEntity)
    private readonly repo: Repository<ProviderEntity>,
  ) {}

  async findAll(): Promise<ProviderEntity[]> {
    this.logger.info('input={}');
    const result = this.repo.find();
    this.logger.debug('completed');
    return result;
  }

  async findById(id: string): Promise<ProviderEntity | null> {
    this.logger.debug(`input=${id}`);
    const result = this.repo.findOne({ where: { id: id as string } });
    this.logger.debug('completed');
    return result;
  }

  async create(data: ProviderCreateData): Promise<ProviderEntity> {
    this.logger.debug(`input=${JSON.stringify(sanitizeProviderForLog(data))}`);
    const result = this.repo.save(this.repo.create(data));
    this.logger.debug('completed');
    return result;
  }

  async update(id: string, data: ProviderUpdatePayload): Promise<void> {
    this.logger.debug(`input=${JSON.stringify(sanitizeProviderForLog({ id, ...data }))}`);
    await this.repo.update(id as string, data);
    this.logger.debug('completed');
  }

  async delete(id: string): Promise<void> {
    this.logger.debug(`input=${id}`);
    await this.repo.delete(id as string);
    this.logger.debug('completed');
  }
}
