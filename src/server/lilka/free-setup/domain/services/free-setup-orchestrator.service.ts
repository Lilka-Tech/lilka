import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { ProviderConnectionTester } from '@/server/lilka/providers/domain/contracts/provider-connection-tester.contract';
import { ProvidersRepository } from '@/server/lilka/providers/domain/repositories/providers.repository';
import { FREE_API_PROVIDER_INFO } from '@/server/lilka/providers/domain/services/free-provider-allowlist.config';
import { ProviderClassifier } from '@/server/lilka/providers/domain/services/provider-classifier.service';
import { UpdateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/update-provider.use-case';

const CLOUDFLARE_ACCOUNT_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;

export type FreeApiKeyStep = {
  provider: string;
  displayName: string;
  keyCreationUrl: string;
  /** True once a provider row carries a stored API key (or is a keyless free API). */
  configured: boolean;
  /** True when no API key is needed (ready out of the box). */
  keyless?: boolean;
  /** True when an account identifier must be supplied alongside the API token. */
  requiresAccountId?: boolean;
};

export type FreeSetupDescription = {
  apiKeys: FreeApiKeyStep[];
};

/**
 * Backend orchestrator for the "Configurar Lilka Free" wizard. Coordinates the
 * 22 curated remote HTTP free API providers; secret values are stored by
 * UpdateProviderUseCase and never returned.
 */
@Injectable()
export class FreeSetupOrchestrator implements OnModuleInit {
  private readonly credentialEdits = new Map<string, symbol>();

  constructor(
    @InjectPinoLogger(FreeSetupOrchestrator.name)
    private readonly logger: PinoLogger,
    private readonly providers: ProvidersRepository,
    private readonly updateProvider: UpdateProviderUseCase,
    private readonly connectionTester: ProviderConnectionTester,
  ) {}

  onModuleInit(): void {
    this.logger.debug('Free setup orchestration is ready');
  }

  /** Full picture of all 22 remote HTTP free providers and their configuration state. */
  async describe(): Promise<FreeSetupDescription> {
    const providers = await this.providers.findAll();
    const providerByName = new Map(providers.map((provider) => [provider.name.toLowerCase(), provider]));
    const apiKeys: FreeApiKeyStep[] = FREE_API_PROVIDER_INFO.map((info) => {
      const row = providerByName.get(info.provider.toLowerCase());
      const configured = info.keyless ? Boolean(row) : Boolean(row?.apiKey?.trim()) && !ProviderClassifier.hasUnconfiguredBaseUrlTemplate(row?.baseUrl);
      return {
        provider: info.provider,
        displayName: info.displayName,
        keyCreationUrl: info.keyCreationUrl,
        configured,
        ...(info.keyless ? { keyless: true } : {}),
        ...(info.requiresAccountId ? { requiresAccountId: true } : {}),
      };
    });

    return { apiKeys };
  }

  /** Stores an API key for a curated remote HTTP free provider and refreshes its model catalog. */
  async applyApiKey(providerName: string, apiKey: string, accountId?: string): Promise<{ configured: boolean }> {
    const info = FREE_API_PROVIDER_INFO.find((entry) => entry.provider.toLowerCase() === providerName.toLowerCase());
    if (!info) throw new Error(`"${providerName}" não é um provedor de tier gratuito suportado.`);
    if (info.keyless) return { configured: true };
    const key = apiKey.trim();
    if (!key) throw new Error('A chave de API não pode ficar vazia.');

    const providers = await this.providers.findAll();
    const provider = providers.find((entry) => entry.name.toLowerCase() === info.provider.toLowerCase());
    if (!provider) throw new Error(`Provedor "${info.displayName}" não encontrado. Reinicie o aplicativo para semear os provedores.`);

    const resolvedBaseUrl = this.resolveProviderBaseUrl(info.requiresAccountId, provider.baseUrl, accountId);
    const revision = Symbol(provider.id);
    this.credentialEdits.set(provider.id, revision);
    try {
      await this.assertValidCandidateKey(provider, resolvedBaseUrl, key);
      await this.assertUnchangedProvider(provider, revision);
      await this.persistValidatedKey(provider, resolvedBaseUrl, key, revision);
    } finally {
      if (this.credentialEdits.get(provider.id) === revision) this.credentialEdits.delete(provider.id);
    }
    this.logger.info(`Stored free-tier API key for ${info.provider}`);
    return { configured: true };
  }

  private resolveProviderBaseUrl(requiresAccountId: boolean | undefined, currentBaseUrl: string, accountId?: string): string {
    if (!requiresAccountId) return currentBaseUrl;
    const normalizedAccountId = accountId?.trim();
    if (normalizedAccountId) {
      if (!CLOUDFLARE_ACCOUNT_ID_PATTERN.test(normalizedAccountId)) {
        throw new Error('O Account ID do Cloudflare informado é inválido.');
      }
      return `https://api.cloudflare.com/client/v4/accounts/${normalizedAccountId}/ai/v1`;
    }
    if (ProviderClassifier.hasUnconfiguredBaseUrlTemplate(currentBaseUrl)) {
      throw new Error('Informe o Account ID do Cloudflare junto com o API Token.');
    }
    return currentBaseUrl;
  }

  private async assertValidCandidateKey(provider: Awaited<ReturnType<ProvidersRepository['findAll']>>[number], baseUrl: string, key: string): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let result: boolean;
    try {
      result = await Promise.race([
        this.connectionTester.testCandidateAuthentication({ name: provider.name, baseUrl, authFields: provider.authFields }, key),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('validation timeout')), 20_000);
        }),
      ]);
    } catch {
      throw new Error('A nova credencial não foi validada. A configuração anterior foi preservada.');
    } finally {
      clearTimeout(timer);
    }
    if (result !== true) throw new Error('A nova credencial não foi validada. A configuração anterior foi preservada.');
  }

  private async assertUnchangedProvider(
    provider: { id: string; apiKey?: string | null; baseUrl: string; authFields?: unknown; name: string },
    revision: symbol,
  ): Promise<void> {
    const current = (await this.providers.findAll()).find((entry) => entry.id === provider.id);
    const unchanged =
      this.credentialEdits.get(provider.id) === revision &&
      JSON.stringify([current?.apiKey, current?.baseUrl, current?.authFields, current?.name]) ===
        JSON.stringify([provider.apiKey, provider.baseUrl, provider.authFields, provider.name]);
    if (!unchanged) throw new Error('A configuração mudou durante a validação. Reabra e tente novamente.');
  }

  private async persistValidatedKey(
    provider: Awaited<ReturnType<ProvidersRepository['findAll']>>[number],
    resolvedBaseUrl: string,
    key: string,
    revision: symbol,
  ): Promise<void> {
    const updateInput = resolvedBaseUrl !== provider.baseUrl ? { id: provider.id, apiKey: key, baseUrl: resolvedBaseUrl } : { id: provider.id, apiKey: key };
    try {
      await this.updateProvider.execute(updateInput, provider);
    } catch {
      const stored = (await this.providers.findAll()).find((entry) => entry.id === provider.id);
      if (stored?.apiKey === key && this.credentialEdits.get(provider.id) === revision) {
        try {
          await this.providers.updateIfUnchanged(
            provider.id,
            { ...provider, apiKey: key, baseUrl: resolvedBaseUrl, configurationRequired: false },
            { apiKey: provider.apiKey ?? null, configurationRequired: provider.configurationRequired },
          );
        } catch {
          /* A concurrent editor owns the newer configuration; never roll it back. */
        }
      }
      throw new Error('A nova credencial não foi salva. A configuração atual foi preservada.');
    }
  }
}
