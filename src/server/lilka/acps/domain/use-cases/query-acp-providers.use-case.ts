import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AcpProviderEntity } from '../entities/acp-provider.entity';
import { AcpProviderRepository } from '../repositories/acp-provider.repository';

@Injectable()
export class QueryAcpProvidersUseCase {
  constructor(
    @InjectPinoLogger(QueryAcpProvidersUseCase.name)
    private readonly logger: PinoLogger,
    private readonly acpProviderRepository: AcpProviderRepository,
  ) {}

  async execute(): Promise<AcpProviderEntity[]> {
    this.logger.info('Querying ACP providers');

    const providers = await this.acpProviderRepository.findAll();

    this.logger.info(`Found ${providers.length} ACP providers`);

    return providers;
  }
}
