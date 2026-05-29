import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ProviderEntity } from '../entities/provider.entity';
import { type ProviderCreateData, ProvidersRepository } from '../repositories/providers.repository';

@Injectable()
export class CreateProviderUseCase {
  constructor(
    @InjectPinoLogger(CreateProviderUseCase.name)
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
