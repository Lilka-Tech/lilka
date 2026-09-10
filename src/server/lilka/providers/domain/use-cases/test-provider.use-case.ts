import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { serverMessage } from '@/server/shared/i18n/server-messages';
import { ProviderConnectionTester } from '../contracts/provider-connection-tester.contract';
import type { TestProviderResult } from '../dtos/test-provider-result';
import { ProvidersRepository } from '../repositories/providers.repository';

@Injectable()
export class TestProviderUseCase {
  constructor(
    @InjectPinoLogger(TestProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
    private readonly connectionTester: ProviderConnectionTester,
  ) {}

  async execute(id: string): Promise<TestProviderResult> {
    this.logger.info(`Testing provider ${id}`);

    const provider = await this.providersRepository.findById(id);
    if (!provider) {
      return { ok: false, error: serverMessage('errors.providers.providerNotFound') };
    }

    return this.connectionTester.testProviderConnection(
      {
        name: provider.name,
        baseUrl: provider.baseUrl,
        authFields: provider.authFields,
      },
      provider.apiKey,
    );
  }
}
