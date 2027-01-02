import { describe, expect, it, mock } from 'bun:test';
import { FreeSetupOrchestrator } from '@/server/lilka/free-setup/domain/services/free-setup-orchestrator.service';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

const logger = { debug() {}, info() {}, warn() {}, error() {} } as any;

function build(overrides: Partial<Record<string, any>> = {}) {
  const deps = {
    providers: { findAll: async () => [] },
    updateProvider: { execute: mock(async () => ({})) },
    connectionTester: { testCandidateAuthentication: mock(async () => true) },
    ...overrides,
  };
  const orchestrator = new FreeSetupOrchestrator(logger, deps.providers as any, deps.updateProvider as any, deps.connectionTester as any);
  return { orchestrator, deps };
}

describe('FreeSetupOrchestrator', () => {
  it('describes all 22 remote HTTP free providers (2 keyless + 20 API keys) with current state and zero ACP/OAuth entries', async () => {
    const { orchestrator } = build({
      providers: {
        findAll: async () => [
          { id: 'p0', name: ProviderName.KILO_GATEWAY, baseUrl: 'https://api.kilo.ai/api/gateway' },
          { id: 'p0b', name: ProviderName.OVHCLOUD, baseUrl: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1' },
          { id: 'p1', name: ProviderName.GROQ, apiKey: 'sk' },
        ],
      },
    });

    const description = await orchestrator.describe();

    expect(Object.keys(description)).toEqual(['apiKeys']);
    expect(description.apiKeys).toHaveLength(22);

    const kiloGateway = description.apiKeys.find((s) => s.provider === ProviderName.KILO_GATEWAY);
    expect(kiloGateway?.configured).toBe(true);
    expect(kiloGateway?.keyless).toBe(true);

    const ovh = description.apiKeys.find((s) => s.provider === ProviderName.OVHCLOUD);
    expect(ovh?.configured).toBe(true);
    expect(ovh?.keyless).toBe(true);

    const groq = description.apiKeys.find((s) => s.provider === ProviderName.GROQ);
    expect(groq?.configured).toBe(true);
    expect(groq?.keyCreationUrl).toContain('groq');

    const cloudflare = description.apiKeys.find((s) => s.provider === ProviderName.CLOUDFLARE);
    expect(cloudflare?.requiresAccountId).toBe(true);
    expect(cloudflare?.configured).toBe(false);
  });

  it('stores an API key via UpdateProviderUseCase', async () => {
    const { orchestrator, deps } = build({
      providers: { findAll: async () => [{ id: 'p1', name: ProviderName.GROQ }] },
    });

    const result = await orchestrator.applyApiKey(ProviderName.GROQ, '  my-key  ');

    expect(result.configured).toBe(true);
    expect(deps.updateProvider.execute).toHaveBeenCalledWith({ id: 'p1', apiKey: 'my-key' }, expect.objectContaining({ id: 'p1', name: ProviderName.GROQ }));
  });

  it('treats keyless providers as ready without requiring an API key mutation', async () => {
    const { orchestrator, deps } = build();
    await expect(orchestrator.applyApiKey(ProviderName.KILO_GATEWAY, '')).resolves.toEqual({ configured: true });
    await expect(orchestrator.applyApiKey(ProviderName.OVHCLOUD, '')).resolves.toEqual({ configured: true });
    expect(deps.updateProvider.execute).not.toHaveBeenCalled();
  });

  it('rejects an unknown or non-free provider', async () => {
    const { orchestrator } = build();
    await expect(orchestrator.applyApiKey(ProviderName.ANTHROPIC, 'k')).rejects.toThrow(/tier gratuito/);
    await expect(orchestrator.applyApiKey(ProviderName.OLLAMA, 'k')).rejects.toThrow(/tier gratuito/);
  });

  it('rejects an empty API key', async () => {
    const { orchestrator } = build();
    await expect(orchestrator.applyApiKey(ProviderName.GROQ, '   ')).rejects.toThrow(/não pode ficar vazia/);
  });

  it('requires and validates Cloudflare Account ID when saving a Cloudflare token', async () => {
    const { orchestrator, deps } = build({
      providers: {
        findAll: async () => [
          {
            id: 'p-cf',
            name: ProviderName.CLOUDFLARE,
            baseUrl: 'https://api.cloudflare.com/client/v4/accounts/YOUR_ACCOUNT_ID/ai/v1',
          },
        ],
      },
    });

    await expect(orchestrator.applyApiKey(ProviderName.CLOUDFLARE, 'cf-token')).rejects.toThrow(/Account ID/);
    await expect(orchestrator.applyApiKey(ProviderName.CLOUDFLARE, 'cf-token', '../bad')).rejects.toThrow(/inválido/);

    const saved = await orchestrator.applyApiKey(ProviderName.CLOUDFLARE, 'cf-token', 'acct_1234567890');
    expect(saved.configured).toBe(true);
    expect(deps.updateProvider.execute).toHaveBeenCalledWith(
      {
        id: 'p-cf',
        apiKey: 'cf-token',
        baseUrl: 'https://api.cloudflare.com/client/v4/accounts/acct_1234567890/ai/v1',
      },
      expect.objectContaining({ id: 'p-cf', name: ProviderName.CLOUDFLARE }),
    );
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

it('validates keys for public-/models and static-only free providers via auth-differentiated chat probe', async () => {
  const { ModelsSeed } = await import('@/server/lilka/models/outbound/seed/models.seed');
  const postHeaders: string[] = [];
  const tester = new ModelsSeed(
    logger,
    {
      get: async () => [{ statusCode: 200, body: { data: [] } }, null],
      post: async (options: { headers: Record<string, string>; body: { messages: unknown[] } }) => {
        expect(options.body.messages).toEqual([]);
        const auth = options.headers.Authorization ?? '';
        postHeaders.push(auth);
        return [{ statusCode: auth === 'Bearer valid-zen' ? 400 : 401 }, null];
      },
    } as never,
    {} as never,
    {} as never,
  );

  expect(await tester.testCandidateAuthentication({ name: ProviderName.OPENCODE_ZEN, baseUrl: 'https://opencode.ai/inference/openai/v1' }, 'valid-zen')).toBe(
    true,
  );
  expect(await tester.testCandidateAuthentication({ name: ProviderName.ZAI, baseUrl: 'https://api.z.ai/api/paas/v4' }, 'valid-zen')).toBe(true);
  expect(await tester.testCandidateAuthentication({ name: ProviderName.ZAI, baseUrl: 'https://api.z.ai/api/paas/v4' }, 'bad-key')).toBe(false);
  expect(postHeaders.length).toBeGreaterThanOrEqual(4);
});

it('uses explicit probeModel for NVIDIA NIM and Vaaya public-/models chat auth differentiation', async () => {
  const { ModelsSeed } = await import('@/server/lilka/models/outbound/seed/models.seed');
  const seenModels: Array<{ url: string; model: string; auth: string }> = [];
  const tester = new ModelsSeed(
    logger,
    {
      get: async () => [{ statusCode: 200, body: { data: [] } }, null],
      post: async (options: { url: string; headers: Record<string, string>; body: { model: string; messages: unknown[] } }) => {
        expect(options.body.messages).toEqual([]);
        const auth = options.headers.Authorization ?? '';
        seenModels.push({ url: options.url, model: options.body.model, auth });
        return [{ statusCode: auth === 'Bearer valid-key' ? 400 : 401 }, null];
      },
    } as never,
    {} as never,
    {} as never,
  );

  expect(await tester.testCandidateAuthentication({ name: ProviderName.NVIDIA_NIM, baseUrl: 'https://integrate.api.nvidia.com/v1' }, 'valid-key')).toBe(true);
  expect(await tester.testCandidateAuthentication({ name: ProviderName.VAAYA, baseUrl: 'https://vaaya.ai/api/llm/v1' }, 'valid-key')).toBe(true);
  expect(seenModels.map((entry) => entry.model)).toEqual([
    'nvidia/nemotron-3.5-lightning-30b-a3b',
    'nvidia/nemotron-3.5-lightning-30b-a3b',
    'vaaya/free',
    'vaaya/free',
  ]);
});
