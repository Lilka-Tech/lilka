import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { isRetiredBuiltinProvider } from '@/server/lilka/providers/domain/services/retired-builtin-providers';
import { ModelEntity } from '../entities/model.entity';
import { ModelsRepository } from '../repositories/models.repository';

@Injectable()
export class QueryModelsByProviderUseCase {
  constructor(
    @InjectPinoLogger(QueryModelsByProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly modelsRepository: ModelsRepository,
  ) {}

  async execute(providerId: string): Promise<ModelEntity[]> {
    this.logger.info(`Querying models by provider ${providerId}`);

    const models = await this.modelsRepository.findByProvider(providerId);

    this.logger.info(`Found ${models.length} models for provider ${providerId}`);

    return models.filter((model) => !isRetiredBuiltinProvider(model.provider?.name));
  }
}
