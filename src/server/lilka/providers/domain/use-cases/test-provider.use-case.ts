import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { serverMessage } from '@/server/shared/i18n/server-messages';
import { ModelSyncContract } from '../contracts/model-sync.contract';
import { ProviderConnectionTester } from '../contracts/provider-connection-tester.contract';
import type { TestProviderResult } from '../dtos/test-provider-result';
import { ProvidersRepository } from '../repositories/providers.repository';
import { ProviderClassifier } from '../services/provider-classifier.service';

@Injectable()
export class TestProviderUseCase {
  constructor(
    @InjectPinoLogger(TestProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
    private readonly connectionTester: ProviderConnectionTester,
    @Optional() private readonly modelSync?: ModelSyncContract,
  ) {}

  async execute(id: string, credentialId?: string): Promise<TestProviderResult> {
    this.logger.info(`Testing provider ${id}`);

    const provider = await this.providersRepository.findById(id);
    if (!provider) {
      return { ok: false, error: serverMessage('errors.providers.providerNotFound') };
    }

    const credential = credentialId ? provider.credentials?.find((item) => item.id === credentialId) : undefined;
    if (credentialId && !credential?.apiKey) return { ok: false, error: 'A chave selecionada não existe neste provedor. Selecione outra chave.' };
    if (
      !credentialId &&
      !provider.apiKey &&
      !provider.authFields?.some((field) => field.value) &&
      !ProviderClassifier.isLocal(provider.name) &&
      provider.credentials?.length
    ) {
      return { ok: false, error: 'Selecione uma chave nomeada para testar e sincronizar os modelos deste provedor.' };
    }
    const config = { name: provider.name, baseUrl: provider.baseUrl, authFields: credentialId ? [] : provider.authFields };
    const apiKey = credentialId ? credential?.apiKey : provider.apiKey;
    const result = await this.connectionTester.testProviderConnection(config, apiKey);
    if (result.ok && credentialId && this.modelSync) {
      try {
        await this.modelSync.seedModels(provider.id, config, apiKey);
      } catch {
        return { ok: false, error: 'A chave conectou, mas não foi possível sincronizar os modelos. Tente novamente.' };
      }
    }
    return result;
  }
}
