import { describe, expect, it, mock } from 'bun:test';
import { FreeSetupOrchestrator } from '@/server/lilka/free-setup/domain/services/free-setup-orchestrator.service';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

const logger = { debug() {}, info() {}, warn() {}, error() {} } as any;

function build(overrides: Partial<Record<string, any>> = {}) {
  const deps = {
    providers: { findAll: async () => [] },
    updateProvider: { execute: mock(async () => ({})) },
    acpRegistry: { listCatalog: async () => ({ version: '1', agents: [] }) },
    acpProviders: { findAll: async () => [] },
    installFromRegistry: { execute: mock(async () => ({ id: 'acp-1', lastTestStatus: 'ok', lastTestError: null })) },
    loginAcpUseCase: { execute: mock(async () => ({ started: true })) },
    oauthConnections: { findAll: async () => [] },
    connectOAuth: {
      initiate: mock(async () => ({ authUrl: 'https://x', externalBrowserOpened: false })),
      completeFlow: mock(async () => ({ email: 'a@b', models: [] })),
    },
    ...overrides,
  };
  const orchestrator = new FreeSetupOrchestrator(
    logger,
    deps.providers as any,
    deps.updateProvider as any,
    deps.acpRegistry as any,
    deps.acpProviders as any,
    deps.installFromRegistry as any,
    deps.loginAcpUseCase as any,
    deps.oauthConnections as any,
    deps.connectOAuth as any,
  );
  return { orchestrator, deps };
}

describe('FreeSetupOrchestrator', () => {
  it('describes api-key, oauth and acp steps with current state', async () => {
    const { orchestrator } = build({
      providers: { findAll: async () => [{ id: 'p1', name: ProviderName.GROQ, apiKey: 'sk' }] },
      oauthConnections: { findAll: async () => [{ providerName: 'openai-account', status: 'connected' }] },
      acpProviders: { findAll: async () => [{ id: 'a1', registryId: 'kilo-code', lastTestStatus: 'ok' }] },
    });

    const description = await orchestrator.describe();

    const groq = description.apiKeys.find((s) => s.provider === ProviderName.GROQ);
    expect(groq?.configured).toBe(true);
    expect(groq?.keyCreationUrl).toContain('groq');

    const openai = description.oauth.find((s) => s.provider === 'openai');
    expect(openai?.connected).toBe(true);

    const kilo = description.acps.find((s) => s.registryId === 'kilo-code');
    expect(kilo?.installed).toBe(true);
    expect(kilo?.healthy).toBe(true);
  });

  it('stores an API key via UpdateProviderUseCase', async () => {
    const { orchestrator, deps } = build({
      providers: { findAll: async () => [{ id: 'p1', name: ProviderName.GROQ }] },
    });

    const result = await orchestrator.applyApiKey(ProviderName.GROQ, '  my-key  ');

    expect(result.configured).toBe(true);
    expect(deps.updateProvider.execute).toHaveBeenCalledWith({ id: 'p1', apiKey: 'my-key' });
  });

  it('rejects an unknown or non-free provider', async () => {
    const { orchestrator } = build();
    await expect(orchestrator.applyApiKey(ProviderName.ANTHROPIC, 'k')).rejects.toThrow(/tier gratuito/);
  });

  it('rejects an empty API key', async () => {
    const { orchestrator } = build();
    await expect(orchestrator.applyApiKey(ProviderName.GROQ, '   ')).rejects.toThrow(/não pode ficar vazia/);
  });

  it('installs only allowlisted free ACP agents', async () => {
    const { orchestrator, deps } = build();
    const result = await orchestrator.installAcp('kilo-code');
    expect(result).toEqual({ id: 'acp-1', healthy: true, error: null });
    expect(deps.installFromRegistry.execute).toHaveBeenCalledWith('kilo-code');

    await expect(orchestrator.installAcp('some-paid-agent')).rejects.toThrow(/lista de agentes ACP gratuitos/);
  });

  it('delegates OAuth initiation', async () => {
    const { orchestrator, deps } = build();
    const result = await orchestrator.initiateOAuth('openai');
    expect(result.authUrl).toBe('https://x');
    expect(deps.connectOAuth.initiate).toHaveBeenCalledWith('openai');
  });
});
