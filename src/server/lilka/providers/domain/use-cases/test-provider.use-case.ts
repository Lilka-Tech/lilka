import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ModelsSeed } from '@/server/lilka/models/outbound/seed/models.seed';
import type { TestProviderResponse } from '../../inbound/dtos/provider.dto';
import { ProvidersRepository } from '../repositories/providers.repository';

@Injectable()
export class TestProviderUseCase {
  constructor(
    @InjectPinoLogger(TestProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
    private readonly modelsSeed: ModelsSeed,
  ) {}

  async execute(id: string): Promise<TestProviderResponse> {
    this.logger.info(`Testing provider ${id}`);

    const provider = await this.providersRepository.findById(id);
    if (!provider) {
      return { ok: false, error: 'Provider não encontrado.' };
    }

    return this.modelsSeed.testProviderConnection(
      {
        name: provider.name,
        baseUrl: provider.baseUrl,
        authFields: provider.authFields,
      },
      provider.apiKey,
    );
  }
}
