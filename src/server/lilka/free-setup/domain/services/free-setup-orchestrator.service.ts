import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { AcpProviderRepository } from '@/server/lilka/acps/domain/repositories/acp-provider.repository';
import { AcpRegistryService } from '@/server/lilka/acps/domain/services/acp-registry.service';
import { InstallFromRegistryUseCase } from '@/server/lilka/acps/domain/use-cases/install-from-registry.use-case';
import { LoginAcpProviderUseCase } from '@/server/lilka/acps/domain/use-cases/login-acp-provider.use-case';
import { getOAuthConfig, listLlmSubscriptionOAuthProviders } from '@/server/lilka/oauth-connections/domain/config/oauth-providers.config';
import { OAuthConnectionsRepository } from '@/server/lilka/oauth-connections/domain/repositories/oauth-connections.repository';
import { ConnectOAuthUseCase } from '@/server/lilka/oauth-connections/domain/use-cases/connect-oauth.use-case';
import { ProviderConnectionTester } from '@/server/lilka/providers/domain/contracts/provider-connection-tester.contract';
import { ProvidersRepository } from '@/server/lilka/providers/domain/repositories/providers.repository';
import { FREE_ACP_REGISTRY_IDS, FREE_API_PROVIDER_INFO, getFreeAcpLoginArgs } from '@/server/lilka/providers/domain/services/free-provider-allowlist.config';
import { UpdateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/update-provider.use-case';
import type { UUID } from '@/server/shared/types/uuid';

export type FreeApiKeyStep = {
  provider: string;
  displayName: string;
  keyCreationUrl: string;
  /** True once a provider row carries a stored API key. */
  configured: boolean;
};

export type FreeOAuthStep = {
  provider: string;
  displayName: string;
  connected: boolean;
};

export type FreeAcpStep = {
  registryId: string;
  name: string;
  distributionType: string;
  installed: boolean;
  healthy: boolean;
  /** True when the agent exposes a Console login (currently Cursor only). */
  supportsConsoleLogin: boolean;
};

export type FreeSetupDescription = {
  apiKeys: FreeApiKeyStep[];
  oauth: FreeOAuthStep[];
  acps: FreeAcpStep[];
};

/**
 * Backend orchestrator for the "Configurar Lilka Free" wizard. It only exposes
 * and coordinates the existing provider/OAuth/ACP capabilities; secret values
 * (API keys, tokens) are stored by their owning use-cases and never returned.
 */
@Injectable()
export class FreeSetupOrchestrator implements OnModuleInit {
  private readonly credentialEdits = new Map<string, symbol>();
  private pendingLoginAll: Promise<FreeLoginAllReport> | null = null;
  constructor(
    @InjectPinoLogger(FreeSetupOrchestrator.name)
    private readonly logger: PinoLogger,
    private readonly providers: ProvidersRepository,
    private readonly updateProvider: UpdateProviderUseCase,
    private readonly acpRegistry: AcpRegistryService,
    private readonly acpProviders: AcpProviderRepository,
    private readonly installFromRegistry: InstallFromRegistryUseCase,
    private readonly loginAcpUseCase: LoginAcpProviderUseCase,
    private readonly oauthConnections: OAuthConnectionsRepository,
    private readonly connectOAuth: ConnectOAuthUseCase,
    private readonly connectionTester: ProviderConnectionTester,
  ) {}

  onModuleInit(): void {
    this.logger.debug('Free setup orchestration is ready');
  }

  /** Full picture of every free resource and its current configuration state. */
  async describe(): Promise<FreeSetupDescription> {
    const [providers, connections, installedAcps] = await Promise.all([this.providers.findAll(), this.oauthConnections.findAll(), this.acpProviders.findAll()]);

    const providerByName = new Map(providers.map((provider) => [provider.name.toLowerCase(), provider]));
    const apiKeys: FreeApiKeyStep[] = FREE_API_PROVIDER_INFO.map((info) => ({
      provider: info.provider,
      displayName: info.displayName,
      keyCreationUrl: info.keyCreationUrl,
      configured: Boolean(providerByName.get(info.provider.toLowerCase())?.apiKey?.trim()),
    }));

    const connectedProviders = new Set(connections.filter((c) => c.status === 'connected').map((c) => c.providerName.toLowerCase()));
    const oauth: FreeOAuthStep[] = listLlmSubscriptionOAuthProviders()
      // OpenAI/ChatGPT has no free tier for API usage, so it is excluded from the
      // free wizard; only subscription accounts with a usable free path remain.
      .filter((config) => config.name.toLowerCase() !== 'openai-account')
      .map((config) => ({
        provider: config.name.replace('-account', ''),
        displayName: config.displayName,
        connected: connectedProviders.has(config.name.toLowerCase()),
      }));

    const installedByRegistry = new Map(
      installedAcps.flatMap((provider) => (provider.registryId ? [[provider.registryId.toLowerCase(), provider] as const] : [])),
    );
    const catalog = await this.acpRegistry.listCatalog(new Map());
    const catalogById = new Map(catalog.agents.map((agent) => [agent.id.toLowerCase(), agent]));
    const acps: FreeAcpStep[] = FREE_ACP_REGISTRY_IDS.map((registryId) => {
      const key = registryId.toLowerCase();
      const installed = installedByRegistry.get(key);
      const catalogEntry = catalogById.get(key);
      return {
        registryId,
        name: catalogEntry?.name ?? registryId,
        distributionType: catalogEntry?.distributionType ?? 'unsupported',
        installed: Boolean(installed),
        healthy: installed?.lastTestStatus === 'ok',
        supportsConsoleLogin: Boolean(getFreeAcpLoginArgs(registryId)),
      };
    });

    return { apiKeys, oauth, acps };
  }

  /** Stores an API key for a curated free provider and refreshes its model catalog. */
  async applyApiKey(providerName: string, apiKey: string): Promise<{ configured: boolean }> {
    const key = apiKey.trim();
    if (!key) throw new Error('A chave de API não pode ficar vazia.');
    const info = FREE_API_PROVIDER_INFO.find((entry) => entry.provider.toLowerCase() === providerName.toLowerCase());
    if (!info) throw new Error(`"${providerName}" não é um provedor de tier gratuito suportado.`);

    const providers = await this.providers.findAll();
    const provider = providers.find((entry) => entry.name.toLowerCase() === info.provider.toLowerCase());
    if (!provider) throw new Error(`Provedor "${info.displayName}" não encontrado. Reinicie o aplicativo para semear os provedores.`);

    const revision = Symbol(provider.id);
    this.credentialEdits.set(provider.id, revision);
    try {
      // Validate a candidate in memory. Never save an invalid credential or expose vendor errors.
      let timer: ReturnType<typeof setTimeout> | undefined;
      let result: boolean;
      try {
        result = await Promise.race([
          this.connectionTester.testCandidateAuthentication(
            {
              name: provider.name,
              baseUrl: provider.baseUrl,
              authFields: provider.authFields,
            },
            key,
          ),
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
      const current = (await this.providers.findAll()).find((entry) => entry.id === provider.id);
      if (
        this.credentialEdits.get(provider.id) !== revision ||
        JSON.stringify([current?.apiKey, current?.baseUrl, current?.authFields, current?.name]) !==
          JSON.stringify([provider.apiKey, provider.baseUrl, provider.authFields, provider.name])
      )
        throw new Error('A configuração mudou durante a validação. Reabra e tente novamente.');
      try {
        await this.updateProvider.execute({ id: provider.id, apiKey: key }, provider);
      } catch {
        const stored = (await this.providers.findAll()).find((entry) => entry.id === provider.id);
        if (stored?.apiKey === key && this.credentialEdits.get(provider.id) === revision) {
          try {
            await this.providers.updateIfUnchanged(
              provider.id,
              { ...provider, apiKey: key, configurationRequired: false },
              { apiKey: provider.apiKey ?? null, configurationRequired: provider.configurationRequired },
            );
          } catch {
            /* A concurrent editor owns the newer configuration; never roll it back. */
          }
        }
        throw new Error('A nova credencial não foi salva. A configuração atual foi preservada.');
      }
    } finally {
      if (this.credentialEdits.get(provider.id) === revision) this.credentialEdits.delete(provider.id);
    }
    this.logger.info(`Stored free-tier API key for ${info.provider}`);
    return { configured: true };
  }

  /** Starts the OAuth flow for a free subscription account. */
  initiateOAuth(providerName: string) {
    if (!getOAuthConfig(providerName)) throw new Error(`OAuth não suportado para "${providerName}".`);
    return this.connectOAuth.initiate(providerName);
  }

  /** Completes the OAuth flow and returns the discovered account models. */
  completeOAuth(providerName: string) {
    return this.connectOAuth.completeFlow(providerName);
  }

  /** Installs a free ACP agent from the registry and returns its provider id + health. */
  async installAcp(registryId: string): Promise<{ id: UUID; healthy: boolean; error?: string | null }> {
    if (!FREE_ACP_REGISTRY_IDS.some((id) => id.toLowerCase() === registryId.toLowerCase())) {
      throw new Error(`"${registryId}" não está na lista de agentes ACP gratuitos.`);
    }
    const provider = await this.installFromRegistry.execute(registryId, {
      reuseInstalled: true,
    });
    return {
      id: provider.id,
      healthy: provider.lastTestStatus === 'ok',
      error: provider.lastTestError,
    };
  }

  /** Triggers the Console login for an ACP agent that supports it (Cursor). */
  loginAcp(id: UUID): Promise<{ started: true }> {
    return this.loginAcpUseCase.execute(id);
  }

  /**
   * One-click onboarding: installs every free ACP agent, starts each agent's
   * browser login (best-effort), and reports the API-key sites the caller should
   * open plus the OAuth provider (GitHub Copilot) the caller should connect.
   *
   * ACP installs and logins run server-side and are collected so a single
   * failing agent never aborts the batch. Browser tabs for API-key sites and the
   * Copilot OAuth flow are opened by the client (a user gesture is required to
   * pop windows), driven by the returned report.
   */
  async loginAll(): Promise<FreeLoginAllReport> {
    // Reopening the modal joins the current login batch instead of starting duplicate CLIs.
    if (!this.pendingLoginAll)
      this.pendingLoginAll = this.connectAll().finally(() => {
        this.pendingLoginAll = null;
      });
    return this.pendingLoginAll;
  }

  private async connectAll(): Promise<FreeLoginAllReport> {
    // Each installation performs the native ACP authenticate handshake. Start all
    // connections together so one pending browser login cannot block the others.
    const acps = await Promise.all(
      FREE_ACP_REGISTRY_IDS.map(async (registryId): Promise<FreeAcpLoginResult> => {
        const result: FreeAcpLoginResult = {
          registryId,
          installed: false,
          loginStarted: false,
        };
        try {
          const provider = await this.installFromRegistry.execute(registryId, { reuseInstalled: true });
          result.installed = true;
          result.healthy = provider.lastTestStatus === 'ok';
          if (!result.healthy) result.loginError = provider.lastTestError ?? 'Handshake ACP pendente.';
          if (!result.healthy && getFreeAcpLoginArgs(registryId)) {
            try {
              await this.loginAcpUseCase.execute(provider.id);
              result.loginStarted = true;
            } catch (error) {
              result.loginError = error instanceof Error ? error.message : String(error);
            }
          }
        } catch (error) {
          result.installError = error instanceof Error ? error.message : String(error);
        }
        return result;
      }),
    );

    // Only providers without a stored key still need their site opened.
    const providers = await this.providers.findAll();
    const configured = new Set(providers.filter((provider) => provider.apiKey?.trim()).map((provider) => provider.name.toLowerCase()));
    const apiKeySites = FREE_API_PROVIDER_INFO.filter((info) => !configured.has(info.provider.toLowerCase())).map((info) => ({
      provider: info.provider as string,
      displayName: info.displayName,
      keyCreationUrl: info.keyCreationUrl,
    }));

    // GitHub Copilot is the only free OAuth subscription (OpenAI is excluded).
    const connections = await this.oauthConnections.findAll();
    const copilotConnected = connections.some((c) => c.providerName.toLowerCase() === 'github-copilot-account' && c.status === 'connected');

    this.logger.info(`loginAll: installed ${acps.filter((a) => a.installed).length}/${acps.length} ACPs, ${apiKeySites.length} key site(s) pending`);
    return {
      acps,
      apiKeySites,
      oauth: { provider: 'github-copilot', connected: copilotConnected },
    };
  }
}

export type FreeAcpLoginResult = {
  registryId: string;
  installed: boolean;
  healthy?: boolean;
  installError?: string;
  loginStarted: boolean;
  loginError?: string;
};

export type FreeLoginAllReport = {
  acps: FreeAcpLoginResult[];
  apiKeySites: Array<{
    provider: string;
    displayName: string;
    keyCreationUrl: string;
  }>;
  oauth: { provider: string; connected: boolean };
};
