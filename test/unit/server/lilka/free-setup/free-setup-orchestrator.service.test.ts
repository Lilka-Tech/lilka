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
    connectionTester: { testCandidateAuthentication: mock(async () => true) },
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
    deps.connectionTester as any,
  );
  return { orchestrator, deps };
}

describe('FreeSetupOrchestrator', () => {
  it('describes api-key, oauth and acp steps with current state', async () => {
    const { orchestrator } = build({
      providers: { findAll: async () => [{ id: 'p1', name: ProviderName.GROQ, apiKey: 'sk' }] },
      oauthConnections: { findAll: async () => [{ providerName: 'github-copilot-account', status: 'connected' }] },
      acpProviders: { findAll: async () => [{ id: 'a1', registryId: 'kilo', lastTestStatus: 'ok' }] },
    });

    const description = await orchestrator.describe();

    const groq = description.apiKeys.find((s) => s.provider === ProviderName.GROQ);
    expect(groq?.configured).toBe(true);
    expect(groq?.keyCreationUrl).toContain('groq');

    const copilot = description.oauth.find((s) => s.provider === 'github-copilot');
    expect(copilot?.connected).toBe(true);

    const kilo = description.acps.find((s) => s.registryId === 'kilo');
    expect(kilo?.installed).toBe(true);
    expect(kilo?.healthy).toBe(true);
  });

  it('stores an API key via UpdateProviderUseCase', async () => {
    const { orchestrator, deps } = build({
      providers: { findAll: async () => [{ id: 'p1', name: ProviderName.GROQ }] },
    });

    const result = await orchestrator.applyApiKey(ProviderName.GROQ, '  my-key  ');

    expect(result.configured).toBe(true);
    expect(deps.updateProvider.execute).toHaveBeenCalledWith({ id: 'p1', apiKey: 'my-key' }, expect.objectContaining({ id: 'p1', name: ProviderName.GROQ }));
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
    const result = await orchestrator.installAcp('kilo');
    expect(result).toEqual({ id: 'acp-1', healthy: true, error: null });
    expect(deps.installFromRegistry.execute).toHaveBeenCalledWith('kilo', { reuseInstalled: true });

    await expect(orchestrator.installAcp('some-paid-agent')).rejects.toThrow(/lista de agentes ACP gratuitos/);
  });

  it('delegates OAuth initiation', async () => {
    const { orchestrator, deps } = build();
    const result = await orchestrator.initiateOAuth('openai');
    expect(result.authUrl).toBe('https://x');
    expect(deps.connectOAuth.initiate).toHaveBeenCalledWith('openai');
  });

  it('excludes OpenAI from the free OAuth steps (no free tier)', async () => {
    const { orchestrator } = build();
    const description = await orchestrator.describe();
    const providers = description.oauth.map((o) => o.provider);
    expect(providers).toContain('github-copilot');
    expect(providers).not.toContain('openai');
  });

  it('loginAll installs every free ACP, starts logins, and reports pending key sites + Copilot', async () => {
    const installed: string[] = [];
    const { orchestrator, deps } = build({
      installFromRegistry: {
        execute: mock(async (registryId: string) => {
          installed.push(registryId);
          return { id: `acp-${registryId}`, lastTestStatus: registryId === 'github-copilot-cli' ? 'error' : 'ok', lastTestError: null };
        }),
      },
      providers: { findAll: async () => [{ id: 'p-groq', name: ProviderName.GROQ, apiKey: 'sk' }] }, // groq already configured
      oauthConnections: { findAll: async () => [] }, // copilot not connected
    });

    const report = await orchestrator.loginAll();

    // Every curated free ACP was installed.
    expect(report.acps.length).toBeGreaterThanOrEqual(5);
    expect(report.acps.every((a) => a.installed)).toBe(true);
    // Curated free ACPs authenticate on first use; none expose a scriptable CLI login here.
    expect(report.acps.some((a) => a.loginStarted)).toBe(false);
    expect(deps.loginAcpUseCase.execute).not.toHaveBeenCalled();
    // groq is configured, so its site is NOT among the pending key sites.
    expect(report.apiKeySites.some((s) => s.provider === ProviderName.GROQ)).toBe(false);
    expect(report.apiKeySites.length).toBeGreaterThan(0);
    // Copilot OAuth is reported as the free subscription to connect.
    expect(report.oauth).toEqual({ provider: 'github-copilot', connected: false });
  });

  it('starts every ACP handshake without waiting for a pending login', async () => {
    let finishFirst!: () => void;
    const first = new Promise<void>((resolve) => {
      finishFirst = resolve;
    });
    const started: string[] = [];
    const { orchestrator } = build({
      installFromRegistry: {
        execute: mock(async (registryId: string) => {
          started.push(registryId);
          if (registryId === 'kilo') await first;
          return { id: `acp-${registryId}`, lastTestStatus: 'ok' };
        }),
      },
    });
    const pending = orchestrator.loginAll();
    await Promise.resolve();
    expect(started).toHaveLength(5);
    finishFirst();
    expect((await pending).acps.every((agent) => agent.healthy)).toBe(true);
  });

  it('joins an in-progress login batch when the user reopens setup', async () => {
    let finish!: () => void;
    const blocked = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const { orchestrator, deps } = build({
      installFromRegistry: {
        execute: mock(async (registryId: string) => {
          if (registryId === 'kilo') await blocked;
          return { id: `acp-${registryId}`, lastTestStatus: 'ok' };
        }),
      },
    });
    const first = orchestrator.loginAll();
    const second = orchestrator.loginAll();
    expect(deps.installFromRegistry.execute).toHaveBeenCalledTimes(5);
    finish();
    expect(await second).toBe(await first);
  });

  it('does not restart CLI login after a successful native authentication handshake', async () => {
    const { orchestrator, deps } = build();
    const report = await orchestrator.loginAll();
    expect(report.acps.every((agent) => agent.healthy)).toBe(true);
    expect(deps.loginAcpUseCase.execute).not.toHaveBeenCalled();
  });

  it('loginAll does not abort when one ACP install fails', async () => {
    let calls = 0;
    const { orchestrator } = build({
      installFromRegistry: {
        execute: mock(async (registryId: string) => {
          calls += 1;
          if (calls === 1) throw new Error('network down');
          return { id: `acp-${registryId}`, lastTestStatus: 'ok', lastTestError: null };
        }),
      },
    });

    const report = await orchestrator.loginAll();
    expect(report.acps[0].installed).toBe(false);
    expect(report.acps[0].installError).toContain('network down');
    expect(report.acps.slice(1).every((a) => a.installed)).toBe(true);
  });
});

it('preserves the stored key when a candidate fails validation', async () => {
  const { orchestrator, deps } = build({
    providers: { findAll: async () => [{ id: 'p1', name: ProviderName.GROQ, apiKey: 'original' }] },
    connectionTester: { testCandidateAuthentication: mock(async () => false) },
  });
  await expect(orchestrator.applyApiKey(ProviderName.GROQ, 'invalid')).rejects.toThrow('preservada');
  expect(deps.updateProvider.execute).not.toHaveBeenCalled();
});
it('rejects stale credential validation when another edit completes first', async () => {
  let release!: (value: boolean) => void;
  let calls = 0;
  const { orchestrator, deps } = build({
    providers: { findAll: async () => [{ id: 'p1', name: ProviderName.GROQ, apiKey: 'original' }] },
    connectionTester: {
      testCandidateAuthentication: () =>
        ++calls === 1
          ? new Promise((resolve) => {
              release = resolve;
            })
          : Promise.resolve(true),
    },
  });
  const first = orchestrator.applyApiKey(ProviderName.GROQ, 'old-candidate');
  await new Promise((resolve) => setTimeout(resolve, 0));
  await orchestrator.applyApiKey(ProviderName.GROQ, 'new-candidate');
  release(true);
  await expect(first).rejects.toThrow('mudou');
  expect(deps.updateProvider.execute).toHaveBeenCalledTimes(1);
  expect(deps.updateProvider.execute).toHaveBeenCalledWith({ id: 'p1', apiKey: 'new-candidate' }, expect.objectContaining({ id: 'p1' }));
});

it('rejects a credential validated against a configuration replaced by another editor', async () => {
  let reads = 0;
  const { orchestrator, deps } = build({
    providers: {
      findAll: async () => [{ id: 'p1', name: ProviderName.GROQ, apiKey: 'original', baseUrl: ++reads === 1 ? 'https://old.example' : 'https://new.example' }],
    },
  });
  await expect(orchestrator.applyApiKey(ProviderName.GROQ, 'candidate')).rejects.toThrow('mudou');
  expect(deps.updateProvider.execute).not.toHaveBeenCalled();
});

it('does not promote credentials accepted by a public catalog, or an indeterminate/invalid authenticated probe', async () => {
  const { ModelsSeed } = await import('@/server/lilka/models/outbound/seed/models.seed');
  for (const statuses of [[200, 200], [401], [200, 500], [200, null]]) {
    let calls = 0;
    const tester = new ModelsSeed(
      logger,
      {
        get: async (options: { timeout: number }) => {
          expect(options.timeout).toBe(8000);
          const status = statuses[calls++];
          return status === null ? [null, new Error('timeout')] : [{ statusCode: status }, null];
        },
      } as never,
      {} as never,
      {} as never,
    );
    const { orchestrator, deps } = build({
      providers: { findAll: async () => [{ id: 'p1', name: ProviderName.GROQ, apiKey: 'working-original', baseUrl: 'https://provider.invalid' }] },
      connectionTester: tester,
    });
    await expect(orchestrator.applyApiKey(ProviderName.GROQ, 'unproven-candidate')).rejects.toThrow('preservada');
    expect(deps.updateProvider.execute).not.toHaveBeenCalled();
  }
});

it('promotes only when candidate succeeds and a fresh synthetic negative credential is explicitly rejected', async () => {
  const { ModelsSeed } = await import('@/server/lilka/models/outbound/seed/models.seed');
  const credentials: string[] = [];
  const tester = new ModelsSeed(
    logger,
    {
      get: async (options: { headers: { Authorization?: string; authorization?: string } }) => {
        const credential = options.headers.Authorization ?? options.headers.authorization ?? '';
        credentials.push(credential);
        return [{ statusCode: credential === 'Bearer candidate' ? 200 : 401 }, null];
      },
    } as never,
    {} as never,
    {} as never,
  );
  const { orchestrator, deps } = build({
    providers: { findAll: async () => [{ id: 'p1', name: ProviderName.GROQ, apiKey: 'original', baseUrl: 'https://provider.invalid' }] },
    connectionTester: tester,
  });
  await orchestrator.applyApiKey(ProviderName.GROQ, 'candidate');
  expect(credentials).toHaveLength(2);
  expect(credentials[1]).toMatch(/^Bearer lilka-invalid-/);
  expect(deps.updateProvider.execute).toHaveBeenCalledTimes(1);
});

it('proves OpenRouter auth using only the official configured-origin key endpoint and validates its response', async () => {
  const { ModelsSeed } = await import('@/server/lilka/models/outbound/seed/models.seed');
  const urls: string[] = [];
  let body: unknown = { data: { label: 'synthetic-test-only' } };
  const tester = new ModelsSeed(
    logger,
    {
      get: async (options: { url: string; headers: Record<string, string> }) => {
        urls.push(options.url);
        return [{ statusCode: options.headers.Authorization === 'Bearer candidate' ? 200 : 401, body }, null];
      },
    } as never,
    {} as never,
    {} as never,
  );
  const configuration = { name: ProviderName.OPENROUTER, baseUrl: 'https://openrouter.ai/api/v1' };
  expect(await tester.testCandidateAuthentication(configuration, 'candidate')).toBe(true);
  expect(urls).toEqual(['https://openrouter.ai/api/v1/key', 'https://openrouter.ai/api/v1/key']);
  body = { data: [] };
  expect(await tester.testCandidateAuthentication(configuration, 'candidate')).toBe(false);
  const before = urls.length;
  for (const baseUrl of [
    'https://proxy.invalid/api/v1',
    'http://openrouter.ai/api/v1',
    'https://openrouter.ai/api/v1?redirect=other',
    'https://user@openrouter.ai/api/v1',
  ]) {
    expect(await tester.testCandidateAuthentication({ ...configuration, baseUrl }, 'candidate')).toBe(false);
  }
  expect(urls.length).toBe(before);
});
