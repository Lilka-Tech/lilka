import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { type ProviderAuthField, ProviderEntity } from '../entities/provider.entity';
import { sanitizeProviderForLog } from '../services/provider-log-sanitizer.service';

export type ProviderCreateData = {
  name: ProviderEntity['name'];
  baseUrl: string;
  apiKey?: string;
  authFields?: ProviderAuthField[];
};

export type ProviderUpdateData = Partial<ProviderCreateData> & { id: string };
export type ProviderUpdatePayload = Partial<ProviderCreateData>;

@Injectable()
export class ProvidersRepository {
  constructor(
    @InjectPinoLogger(ProvidersRepository.name)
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

  async create(data: ProviderCreateData): Promise<ProviderEntity> {
    this.logger.info(`input=${JSON.stringify(sanitizeProviderForLog(data))}`);
    const result = this.repo.save(this.repo.create(data));
    this.logger.info('completed');
    return result;
  }

  async update(id: string, data: ProviderUpdatePayload): Promise<void> {
    this.logger.info(`input=${JSON.stringify(sanitizeProviderForLog({ id, ...data }))}`);
    await this.repo.update(id as string, data);
    this.logger.info('completed');
  }

  async delete(id: string): Promise<void> {
    this.logger.info(`input=${id}`);
    await this.repo.delete(id as string);
    this.logger.info('completed');
  }
}
