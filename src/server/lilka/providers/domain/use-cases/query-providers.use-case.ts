import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ProviderEntity } from '../entities/provider.entity';
import { ProvidersRepository } from '../repositories/providers.repository';

@Injectable()
export class QueryProvidersUseCase {
  constructor(
    @InjectPinoLogger(QueryProvidersUseCase.name)
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
  ) {}

  async execute(): Promise<ProviderEntity[]> {
    this.logger.debug({}, 'Querying providers');
    return this.providersRepository.findAll();
  }
}
