import { BadRequestException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { AiPort } from '@/server/shared/modules/ai/ai.port';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';

const EXCLUDED_EVAL_PROVIDERS = new Set(['lilka-free', 'whisper-local', 'local-onnx', 'transformers', 'github-copilot-account']);
const KEYLESS_EVAL_PROVIDERS = new Set(['kilo-gateway', 'ollama', 'lmstudio', 'llamacpp', 'vllm']);
const FAST_MODEL_RE = /free|flash|mini|nano|haiku/i;

export interface EvalModelInvocationResult {
  readonly text: string;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly modelName: string;
  readonly providerName: string;
}

function effectiveProviderApiKey(model: ModelEntity): string {
  const direct = model.provider?.apiKey?.trim();
  if (direct) return direct;
  return model.provider?.credentials?.find((cred) => cred.apiKey?.trim())?.apiKey?.trim() ?? '';
}

function hasExplicitCredentials(model: ModelEntity): boolean {
  if (effectiveProviderApiKey(model)) return true;
  return Boolean(model.provider?.authFields?.some((field) => field.value?.trim()));
}

function isRunnableEvalModel(model: ModelEntity): boolean {
  if (model.interactionKind !== 'generative' || !model.provider) return false;
  if (model.provider.configurationRequired) return false;
  const providerName = model.provider.name.toLowerCase();
  if (EXCLUDED_EVAL_PROVIDERS.has(providerName)) return false;
  if (providerName === 'custom-models') return Boolean(model.routerConfig);
  return hasExplicitCredentials(model) || KEYLESS_EVAL_PROVIDERS.has(providerName);
}

function spreadByProvider(models: readonly ModelEntity[]): ModelEntity[] {
  const primary: ModelEntity[] = [];
  const overflow: ModelEntity[] = [];
  const seenProviders = new Set<string>();
  for (const model of models) {
    const providerKey = model.provider.name.toLowerCase();
    if (!seenProviders.has(providerKey)) {
      seenProviders.add(providerKey);
      primary.push(model);
    } else {
      overflow.push(model);
    }
  }
  return [...primary, ...overflow];
}

export function orderRunnableEvalModels(
  models: readonly ModelEntity[],
  options?: { requestedModel?: string | null; defaultModelId?: string | null },
): ModelEntity[] {
  const runnable = models.filter(isRunnableEvalModel);
  const picked: ModelEntity[] = [];
  const seenIds = new Set<string>();
  const pushUnique = (model: ModelEntity | undefined) => {
    if (!model || seenIds.has(model.id)) return;
    seenIds.add(model.id);
    picked.push(model);
  };

  if (options?.requestedModel) {
    const target = options.requestedModel.trim();
    pushUnique(runnable.find((m) => m.id === target || m.name === target));
  }
  if (options?.defaultModelId) {
    pushUnique(runnable.find((m) => m.id === options.defaultModelId));
  }

  const keyedFast = runnable.filter((m) => hasExplicitCredentials(m) && FAST_MODEL_RE.test(m.name));
  const keyedOther = runnable.filter((m) => hasExplicitCredentials(m) && !FAST_MODEL_RE.test(m.name));
  const remaining = runnable.filter((m) => !hasExplicitCredentials(m));

  for (const model of [...spreadByProvider(keyedFast), ...spreadByProvider(keyedOther), ...spreadByProvider(remaining)]) {
    pushUnique(model);
  }
  return picked;
}

export function toEvalAiModelConfig(model: ModelEntity): AiModelConfig {
  return {
    id: model.id,
    name: model.name,
    provider: {
      name: model.provider.name,
      apiKey: effectiveProviderApiKey(model),
      baseUrl: model.provider.baseUrl ?? '',
      authFields: model.provider.authFields ?? [],
      configurationRequired: model.provider.configurationRequired,
    },
  };
}

export async function resolveRunnableEvalModels(dataSource: DataSource, requestedModel?: string | null): Promise<ModelEntity[]> {
  const models = await dataSource.getRepository(ModelEntity).find({
    relations: { provider: true },
  });
  let defaultModelId: string | null = null;
  if (dataSource.hasMetadata(UserSettingsEntity)) {
    const settings = await dataSource.getRepository(UserSettingsEntity).findOne({ where: {} });
    defaultModelId = settings?.defaultCapabilityModels?.transcriptCleanup?.modelId ?? null;
  }
  return orderRunnableEvalModels(models, { requestedModel, defaultModelId });
}

export async function invokeEvalLanguageModel(input: {
  ai?: AiPort;
  dataSource?: DataSource;
  requestedModel?: string | null;
  signal?: AbortSignal;
  maxAttempts?: number;
  run: (
    instance: unknown,
    sdk: Awaited<ReturnType<typeof loadAiRuntime>>,
    model: ModelEntity,
  ) => Promise<{ text: string; tokensIn: number; tokensOut: number }>;
}): Promise<EvalModelInvocationResult> {
  if (!input.ai || !input.dataSource) {
    throw new BadRequestException('No model runtime configured for eval execution');
  }
  const candidates = await resolveRunnableEvalModels(input.dataSource, input.requestedModel);
  if (candidates.length === 0) {
    throw new BadRequestException('No runnable generative model found for eval execution');
  }
  const sdk = await loadAiRuntime();
  const limit = Math.min(candidates.length, input.maxAttempts ?? 4);
  let lastError: unknown;
  for (let index = 0; index < limit; index += 1) {
    if (input.signal?.aborted) throw input.signal.reason ?? new Error('Eval model invocation aborted');
    const model = candidates[index];
    try {
      const instance = await input.ai.getModelInstanceAsync(toEvalAiModelConfig(model));
      const outcome = await input.run(instance, sdk, model);
      return {
        text: outcome.text,
        tokensIn: outcome.tokensIn,
        tokensOut: outcome.tokensOut,
        modelName: model.name,
        providerName: model.provider.name,
      };
    } catch (error) {
      if (input.signal?.aborted) throw error;
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new BadRequestException('All candidate eval models failed');
}
