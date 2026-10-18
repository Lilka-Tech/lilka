import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ProviderEntity } from '../entities/provider.entity';
import { ProvidersRepository } from '../repositories/providers.repository';
import { isRemovedCustomProvider } from '../services/removed-custom-providers';
import { isRetiredBuiltinProvider } from '../services/retired-builtin-providers';

@Injectable()
export class QueryProvidersUseCase {
  constructor(
    @InjectPinoLogger(QueryProvidersUseCase.name)
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
  ) {}

  async execute(): Promise<ProviderEntity[]> {
    this.logger.debug({}, 'Querying providers');
    const providers = await this.providersRepository.findAll();
    return providers
      .filter((provider) => !isRemovedCustomProvider(provider.name) && !isRetiredBuiltinProvider(provider.name))
      .sort((left, right) => left.name.localeCompare(right.name, 'en', { sensitivity: 'base' }));
  }
}
