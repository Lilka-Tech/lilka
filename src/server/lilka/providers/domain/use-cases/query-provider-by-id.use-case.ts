import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ProviderEntity } from '../entities/provider.entity';
import { ProvidersRepository } from '../repositories/providers.repository';

@Injectable()
export class QueryProviderByIdUseCase {
  constructor(
    @InjectPinoLogger(QueryProviderByIdUseCase.name)
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
  ) {}

  async execute(id: string): Promise<ProviderEntity | null> {
    this.logger.info(`Fetching provider: ${id}`);
    return this.providersRepository.findById(id);
  }
}
