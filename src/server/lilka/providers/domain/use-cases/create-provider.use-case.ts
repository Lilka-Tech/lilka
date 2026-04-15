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
  ) {
    this.logger.setContext(CreateProviderUseCase.name);
  }

  async execute(data: ProviderCreateData): Promise<ProviderEntity> {
    this.logger.info(`Creating provider: ${data.name}`);
    return this.providersRepository.create(data);
  }
}
