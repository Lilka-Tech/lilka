import type { INestApplicationContext } from '@nestjs/common';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ModelsRepository } from '@/server/lilka/models/domain/repositories/models.repository';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import type { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ProvidersRepository } from '@/server/lilka/providers/domain/repositories/providers.repository';
import { CreateProviderUseCase } from '@/server/lilka/providers/domain/use-cases/create-provider.use-case';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { CliConfigError, type CliProviderOptions } from '../types';

export interface ResolvedCliProviderModel {
  provider: ProviderEntity;
  model: ModelEntity | null;
}

interface ProviderPreset {
  canonicalName: string;
  apiKeyEnvVars: readonly string[];
  baseUrlEnvVars: readonly string[];
  defaultBaseUrl: string;
}

const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    canonicalName: ProviderName.ANTHROPIC,
    apiKeyEnvVars: ['ANTHROPIC_API_KEY'],
    baseUrlEnvVars: ['ANTHROPIC_BASE_URL'],
    defaultBaseUrl: 'https://api.anthropic.com/v1',
  },
  {
    canonicalName: ProviderName.OPENAI,
    apiKeyEnvVars: ['OPENAI_API_KEY'],
    baseUrlEnvVars: ['OPENAI_BASE_URL'],
    defaultBaseUrl: 'https://api.openai.com/v1',
  },
  {
    canonicalName: ProviderName.DEEPSEEK,
    apiKeyEnvVars: ['DEEPSEEK_API_KEY'],
    baseUrlEnvVars: ['DEEPSEEK_BASE_URL'],
    defaultBaseUrl: 'https://api.deepseek.com/v1',
  },
  {
    canonicalName: ProviderName.GOOGLE,
    apiKeyEnvVars: ['GEMINI_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY'],
    baseUrlEnvVars: ['GOOGLE_BASE_URL'],
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  },
  {
    canonicalName: ProviderName.OPENROUTER,
    apiKeyEnvVars: ['OPENROUTER_API_KEY'],
    baseUrlEnvVars: ['OPENROUTER_BASE_URL'],
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
  },
];

const PROVIDER_ALIASES: Readonly<Record<string, string>> = {
  claude: ProviderName.ANTHROPIC,
  gemini: ProviderName.GOOGLE,
  'google-ai': ProviderName.GOOGLE,
  'openai-compatible': 'custom',
  litellm: 'custom',
};

function firstEnvValue(env: NodeJS.ProcessEnv, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = env[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

function normalizeProviderName(raw: string): string {
  const lowered = raw.trim().toLowerCase();
  return PROVIDER_ALIASES[lowered] ?? lowered;
}

function findPreset(providerName: string): ProviderPreset | undefined {
  return PROVIDER_PRESETS.find((preset) => preset.canonicalName === providerName);
}

function detectProviderFromEnv(env: NodeJS.ProcessEnv): ProviderPreset | undefined {
  for (const preset of PROVIDER_PRESETS) {
    if (firstEnvValue(env, preset.apiKeyEnvVars)) {
      return preset;
    }
  }
  return undefined;
}

function hasAnyProviderFlags(options: CliProviderOptions): boolean {
  return Boolean(options.provider || options.model || options.baseUrl || options.apiKeyEnv || options.apiKey !== undefined);
}

function resolveExplicitApiKey(options: CliProviderOptions, env: NodeJS.ProcessEnv): string | undefined {
  if (options.apiKey !== undefined) return options.apiKey;
  if (!options.apiKeyEnv) return undefined;
  const value = env[options.apiKeyEnv]?.trim();
  if (!value) {
    throw new CliConfigError(`Environment variable "${options.apiKeyEnv}" specified by --api-key-env is not set or is empty.`, 'MISSING_API_KEY_ENV');
  }
  return value;
}

function inferProviderName(options: CliProviderOptions, env: NodeJS.ProcessEnv): string | undefined {
  if (options.provider) return normalizeProviderName(options.provider);
  if (options.baseUrl) return 'custom';
  return detectProviderFromEnv(env)?.canonicalName;
}

async function resolveModelWithoutProvider(modelsRepository: ModelsRepository, options: CliProviderOptions): Promise<ResolvedCliProviderModel | null> {
  if (options.model) {
    const existingModel = await modelsRepository.findByNameWithProvider(options.model);
    if (existingModel?.provider) {
      return { provider: existingModel.provider, model: existingModel };
    }
    throw new CliConfigError(
      `Model "${options.model}" was not found and no provider could be inferred. Pass --provider (or --base-url) or set a provider API key environment variable.`,
      'UNRESOLVED_MODEL_PROVIDER',
    );
  }
  if (!hasAnyProviderFlags(options)) return null;
  throw new CliConfigError(
    'Unable to determine provider. Pass --provider <name> (or --base-url <url> for OpenAI-compatible endpoints) or set a standard API key env var.',
    'MISSING_PROVIDER',
  );
}

function resolveProviderApiKey(
  explicitApiKey: string | undefined,
  preset: ProviderPreset | undefined,
  env: NodeJS.ProcessEnv,
  existingProvider: ProviderEntity | null,
): string | undefined {
  if (explicitApiKey !== undefined) return explicitApiKey;
  const envKeys = preset ? preset.apiKeyEnvVars : ['OPENAI_API_KEY', 'LILKA_API_KEY'];
  return firstEnvValue(env, envKeys) ?? existingProvider?.apiKey;
}

function resolveProviderBaseUrl(
  options: CliProviderOptions,
  preset: ProviderPreset | undefined,
  env: NodeJS.ProcessEnv,
  existingProvider: ProviderEntity | null,
  providerName: string,
): string {
  const envKeys = preset ? preset.baseUrlEnvVars : ['LILKA_BASE_URL'];
  const candidates = [options.baseUrl?.trim(), firstEnvValue(env, envKeys), existingProvider?.baseUrl, preset?.defaultBaseUrl];
  const resolved = candidates.find(Boolean);
  if (!resolved) {
    throw new CliConfigError(`Provider "${providerName}" requires --base-url <url>.`, 'MISSING_BASE_URL');
  }
  return resolved;
}

async function upsertProviderEntity(
  providersRepository: ProvidersRepository,
  createProviderUseCase: CreateProviderUseCase,
  existingProvider: ProviderEntity | null,
  providerName: string,
  baseUrl: string,
  apiKey: string | undefined,
): Promise<ProviderEntity> {
  const apiKeyField = apiKey !== undefined ? { apiKey } : {};
  if (existingProvider) {
    const updatePayload = { baseUrl, ...apiKeyField, configurationRequired: false };
    await providersRepository.update(existingProvider.id, updatePayload);
    return (await providersRepository.findById(existingProvider.id)) ?? { ...existingProvider, ...updatePayload };
  }
  return createProviderUseCase.execute({
    name: providerName,
    baseUrl,
    ...apiKeyField,
    configurationRequired: false,
  });
}

function resolveFallbackProviderModel(provider: ProviderEntity, providerModels: ModelEntity[], requireModel: boolean): ResolvedCliProviderModel {
  const existingGenerative = providerModels.find((item) => item.interactionKind === 'generative') ?? providerModels[0] ?? null;
  if (existingGenerative) {
    existingGenerative.provider = provider;
    return { provider, model: existingGenerative };
  }
  if (requireModel) {
    throw new CliConfigError(`No model specified for provider "${provider.name}". Pass --model <modelName>.`, 'MISSING_MODEL');
  }
  return { provider, model: null };
}

function inferDefaultContextWindow(modelName: string): number {
  const normalized = modelName.trim().toLowerCase();
  if (normalized.startsWith('gemini-')) return 1_000_000;
  if (normalized.startsWith('claude-') || /^(?:gpt-5|o[134])/.test(normalized)) return 200_000;
  return 128_000;
}

async function resolveOrCreateProviderModel(
  modelsRepository: ModelsRepository,
  createModelUseCase: CreateModelUseCase,
  provider: ProviderEntity,
  requestedModelName: string | undefined,
  requireModel: boolean,
): Promise<ResolvedCliProviderModel> {
  const providerModels = await modelsRepository.findByProvider(provider.id);
  if (!requestedModelName) {
    return resolveFallbackProviderModel(provider, providerModels, requireModel);
  }

  const existingModel = providerModels.find((item) => item.name === requestedModelName) ?? null;
  if (existingModel) {
    existingModel.provider = provider;
    return { provider, model: existingModel };
  }

  const createdModel = await createModelUseCase.execute({
    providerId: provider.id,
    name: requestedModelName,
    supportsTools: true,
    supportsStreaming: true,
    contextWindow: inferDefaultContextWindow(requestedModelName),
  });
  const hydratedModel = (await modelsRepository.findById(createdModel.id)) ?? createdModel;
  hydratedModel.provider = provider;
  return { provider, model: hydratedModel };
}

/**
 * Resolves and upserts the CLI's target `ProviderEntity` and `ModelEntity`
 * from explicit CLI flags and/or standard environment variables without
 * triggering remote model-catalog network syncs.
 */
export async function bootstrapCliProviderAndModel(
  app: INestApplicationContext,
  options: CliProviderOptions,
  context: { env?: NodeJS.ProcessEnv; requireModel?: boolean } = {},
): Promise<ResolvedCliProviderModel | null> {
  const env = context.env ?? process.env;
  const requireModel = context.requireModel ?? false;
  const providersRepository = app.get(ProvidersRepository, { strict: false });
  const createProviderUseCase = app.get(CreateProviderUseCase, { strict: false });
  const modelsRepository = app.get(ModelsRepository, { strict: false });
  const createModelUseCase = app.get(CreateModelUseCase, { strict: false });

  const explicitApiKey = resolveExplicitApiKey(options, env);
  const providerName = inferProviderName(options, env);
  if (!providerName) {
    return resolveModelWithoutProvider(modelsRepository, options);
  }

  const preset = findPreset(providerName);
  const allProviders = await providersRepository.findAll();
  const existingProvider = allProviders.find((item) => item.name.toLowerCase() === providerName.toLowerCase()) ?? null;
  const resolvedApiKey = resolveProviderApiKey(explicitApiKey, preset, env, existingProvider);
  const resolvedBaseUrl = resolveProviderBaseUrl(options, preset, env, existingProvider, providerName);
  const provider = await upsertProviderEntity(providersRepository, createProviderUseCase, existingProvider, providerName, resolvedBaseUrl, resolvedApiKey);

  return resolveOrCreateProviderModel(modelsRepository, createModelUseCase, provider, options.model?.trim(), requireModel);
}
