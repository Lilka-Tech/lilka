import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ProviderEntity } from '../entities/provider.entity';
import { ProvidersRepository } from '../repositories/providers.repository';
import type { ProviderCreateData } from '../types/provider-create-data.type';

@Injectable()
export class CreateProviderUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
  ) {}

  async execute(data: ProviderCreateData): Promise<ProviderEntity> {
    this.logger.info(`Creating provider: ${data.name}`);
    const provider = await this.providersRepository.create(data);
    this.logger.info(`Completed creating provider: ${data.name}`);
    return provider;
  }
}
