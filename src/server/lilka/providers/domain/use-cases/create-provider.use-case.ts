import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ProviderEntity } from '../entities/provider.entity';
import { type ProviderCreateData, ProvidersRepository } from '../repositories/providers.repository';
import { ProviderClassifier } from '../services/provider-classifier.service';

@Injectable()
export class CreateProviderUseCase {
  constructor(
    @InjectPinoLogger(CreateProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
  ) {}

  async execute(initialData: ProviderCreateData): Promise<ProviderEntity> {
    let data: ProviderCreateData = initialData;

    const name = data.name.trim();
    if (!name) throw new BadRequestException('O nome do provider não pode ficar vazio.');
    data = { ...data, name };
    this.logger.info(`Creating provider: ${data.name}`);
    const provider = await this.providersRepository.create({ ...data, billingMode: data.billingMode ?? ProviderClassifier.defaultBillingMode(data.name) });
    this.logger.info(`Completed creating provider: ${data.name}`);
    return provider;
  }
}
