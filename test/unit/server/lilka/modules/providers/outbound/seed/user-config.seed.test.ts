import { afterEach, describe, expect, it } from 'bun:test';
import { UserConfigSeed } from '@/server/lilka/providers/outbound/seed/user-config.seed';

type StoredProvider = {
  id: string;
  name: string;
  baseUrl: string;
  apiKey?: string;
  configurationRequired?: boolean;
  billingMode?: string;
};

type StoredModel = {
  id: string;
  name: string;
  provider: StoredProvider;
};

function createRepos(initialProviders: StoredProvider[] = []) {
  const providers: StoredProvider[] = [...initialProviders];
  const models: StoredModel[] = [];
  let seq = 1;

  const providerRepo = {
    findOne: async ({ where }: { where: { name: string } }) => providers.find((p) => p.name === where.name) ?? null,
    update: async (id: string, patch: Partial<StoredProvider>) => {
      const target = providers.find((p) => p.id === id);
      if (target) Object.assign(target, patch);
    },
    create: (data: Omit<StoredProvider, 'id'>) => ({ id: `prov-${seq++}`, ...data }),
    save: async (entity: StoredProvider) => {
      providers.push(entity);
      return entity;
    },
  };

  const modelRepo = {
    findOne: async ({ where }: { where: { name: string; provider: { id: string } } }) =>
      models.find((m) => m.name === where.name && m.provider.id === where.provider.id) ?? null,
    create: (data: Omit<StoredModel, 'id'>) => ({ id: `model-${seq++}`, ...data }),
    save: async (entity: StoredModel) => {
      models.push(entity);
      return entity;
    },
  };

  return { providers, models, providerRepo, modelRepo };
}

const envRef = (name: string) => `\${${name}}`;

describe('UserConfigSeed', () => {
  const touchedEnvKeys: string[] = [];

  function setTempEnv(key: string, value: string) {
    if (!touchedEnvKeys.includes(key)) touchedEnvKeys.push(key);
    process.env[key] = value;
  }

  afterEach(() => {
    for (const key of touchedEnvKeys.splice(0)) delete process.env[key];
  });

  it('falls back to process.env for env placeholders in api_key and base_url when absent from ~/.agents/.env', async () => {
    setTempEnv('LILKA_TEST_API_KEY', 'sk-from-process');
    setTempEnv('LILKA_TEST_BASE_URL', 'http://proxy.internal:8080/v1');

    const { providers, models, providerRepo, modelRepo } = createRepos();
    const userConfig = {
      read: async () => ({
        version: 1,
        providers: [
          {
            id: 'anthropic',
            api_key: envRef('LILKA_TEST_API_KEY'),
            base_url: envRef('LILKA_TEST_BASE_URL'),
            models: ['claude-sonnet-4-6'],
          },
        ],
        tiers: {},
      }),
      readEnv: async () => new Map<string, string>(),
    };

    const seed = new UserConfigSeed(userConfig as any, providerRepo as any, modelRepo as any);
    await seed.runBootstrap();

    expect(providers).toHaveLength(1);
    expect(providers[0]).toMatchObject({
      name: 'anthropic',
      apiKey: 'sk-from-process',
      baseUrl: 'http://proxy.internal:8080/v1',
      configurationRequired: false,
    });
    expect(models.map((m) => m.name)).toEqual(['claude-sonnet-4-6']);
  });

  it('prefers non-empty ~/.agents/.env entries over process.env while falling back for missing or empty keys', async () => {
    setTempEnv('LILKA_TEST_KEY_SHARED', 'sk-from-process');
    setTempEnv('LILKA_TEST_KEY_EMPTY_IN_FILE', 'sk-process-fallback');
    setTempEnv('LILKA_TEST_PROXY_PORT', '9000');

    const { providers, providerRepo, modelRepo } = createRepos([
      { id: 'prov-existing', name: 'openai', baseUrl: 'https://api.openai.com/v1', configurationRequired: true },
    ]);
    const userConfig = {
      read: async () => ({
        version: 1,
        providers: [
          {
            id: 'openai',
            api_key: envRef('LILKA_TEST_KEY_SHARED'),
            base_url: `http://${envRef('LILKA_TEST_PROXY_HOST')}:${envRef('LILKA_TEST_PROXY_PORT')}/v1`,
            models: ['gpt-5'],
          },
          {
            id: 'google',
            api_key: envRef('LILKA_TEST_KEY_EMPTY_IN_FILE'),
            base_url: envRef('LILKA_TEST_UNSET_URL'),
            models: [],
          },
        ],
        tiers: {},
      }),
      readEnv: async () =>
        new Map<string, string>([
          ['LILKA_TEST_KEY_SHARED', 'sk-from-dotenv'],
          ['LILKA_TEST_KEY_EMPTY_IN_FILE', ''],
          ['LILKA_TEST_PROXY_HOST', 'dotenv.proxy'],
        ]),
    };

    const seed = new UserConfigSeed(userConfig as any, providerRepo as any, modelRepo as any);
    await seed.runBootstrap();

    const openai = providers.find((p) => p.name === 'openai');
    expect(openai).toMatchObject({
      apiKey: 'sk-from-dotenv',
      baseUrl: 'http://dotenv.proxy:9000/v1',
      configurationRequired: false,
    });

    const google = providers.find((p) => p.name === 'google');
    expect(google).toMatchObject({
      apiKey: 'sk-process-fallback',
      baseUrl: '',
      configurationRequired: false,
    });
  });

  it('preserves existing provider baseUrl when a base_url placeholder resolves to empty', async () => {
    setTempEnv('LILKA_TEST_ONLY_KEY', 'sk-present');

    const { providers, providerRepo, modelRepo } = createRepos([
      { id: 'prov-existing', name: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', configurationRequired: true },
    ]);
    const userConfig = {
      read: async () => ({
        version: 1,
        providers: [
          {
            id: 'anthropic',
            api_key: envRef('LILKA_TEST_ONLY_KEY'),
            base_url: envRef('LILKA_TEST_MISSING_BASE_URL'),
            models: [],
          },
        ],
        tiers: {},
      }),
      readEnv: async () => new Map<string, string>(),
    };

    const seed = new UserConfigSeed(userConfig as any, providerRepo as any, modelRepo as any);
    await seed.runBootstrap();

    expect(providers[0]).toMatchObject({
      name: 'anthropic',
      apiKey: 'sk-present',
      baseUrl: 'https://api.anthropic.com/v1',
      configurationRequired: false,
    });
  });
});
