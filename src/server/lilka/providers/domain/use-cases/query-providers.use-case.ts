import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ProviderEntity } from '../entities/provider.entity';
import { ProvidersRepository } from '../repositories/providers.repository';

@Injectable()
export class QueryProvidersUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
  ) {
    this.logger.setContext(QueryProvidersUseCase.name);
  }

  async execute(): Promise<ProviderEntity[]> {
    return this.providersRepository.findAll();
  }
}
