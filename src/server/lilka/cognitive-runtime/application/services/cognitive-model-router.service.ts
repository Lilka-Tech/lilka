import type { LanguageModelV3, LanguageModelV3CallOptions, LanguageModelV3StreamPart, LanguageModelV3StreamResult } from '@ai-sdk/provider';
import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { wrapProvider } from 'ai';
import { Repository } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { withCognitivePolicy, withConfiguredInvocation } from '@/server/shared/modules/ai/cognitive-execution-policy';
import { languageModelProviderUnavailableReason } from '@/server/shared/modules/ai/model-provider-capabilities';
import { parseRuntimeCognitivePolicy } from '@/server/shared/types/cognitive-policy';
import { modelCognitiveCapabilities, supportsCognitiveOperation } from '../../domain/services/cognitive-engine-capabilities';
import { CognitiveOperationUnsupportedError } from '../../domain/services/cognitive-operation-error';
import type { CognitiveEngineRef, CognitiveFallbackTrigger, CognitiveOperation, CognitivePolicy } from '../../domain/types/cognitive-policy.types';
import { CognitivePolicySchema } from '../../domain/types/cognitive-policy.types';
import { DecisionTelemetryService } from './decision-telemetry.service';
import { FreeModelPoolService } from './free-model-pool.service';

type InvocationContext = { traceId?: string; modelCallId?: string; engineName?: string };
type OutputValidator = (text: string) => void | Promise<void>;
class InvalidOutputError extends Error {
  readonly code = 'invalid_decision';
  constructor(cause: unknown) {
    super('cognitive_engine_invalid_output', { cause });
  }
}
class EngineTimeoutError extends Error {
  readonly code = 'cognitive_engine_timeout';
  constructor() {
    super('cognitive_engine_timeout');
    this.name = 'TimeoutError';
  }
}

function assertHealthyStreamPart(part: LanguageModelV3StreamPart): void {
  if (part.type === 'error') throw part.error;
  if (part.type === 'finish' && part.finishReason.unified === 'error') throw new Error('cognitive_engine_generation_failed');
}

function isStreamAnswer(part: LanguageModelV3StreamPart): boolean {
  return part.type === 'tool-call' || (part.type === 'text-delta' && Boolean(part.delta.trim()));
}

function isVisibleStreamOutput(part: LanguageModelV3StreamPart): boolean {
  return isStreamAnswer(part) || (part.type === 'reasoning-delta' && Boolean(part.delta.trim()));
}

/** Deadline remains active until a stream is consumed or cancelled, even if its provider ignores abort. */
function deadline(timeoutMs: number, parent?: AbortSignal) {
  parent?.throwIfAborted();
  const controller = new AbortController();
  const abort = () => controller.abort(parent?.reason);
  parent?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => controller.abort(new EngineTimeoutError()), timeoutMs);
  return {
    signal: controller.signal,
    async wait<T>(operation: PromiseLike<T>): Promise<T> {
      controller.signal.throwIfAborted();
      let rejectOnAbort: (() => void) | undefined;
      const stopped = new Promise<never>((_resolve, reject) => {
        rejectOnAbort = () => reject(controller.signal.reason);
        controller.signal.addEventListener('abort', rejectOnAbort, { once: true });
      });
      try {
        return await Promise.race([operation, stopped]);
      } finally {
        if (rejectOnAbort) controller.signal.removeEventListener('abort', rejectOnAbort);
      }
    },
    close() {
      clearTimeout(timer);
      parent?.removeEventListener('abort', abort);
    },
    cancel(reason?: unknown) {
      controller.abort(reason);
    },
  };
}

@Injectable()
export class CognitiveModelRouterService {
  constructor(
    @InjectRepository(ModelEntity) private readonly models: Repository<ModelEntity>,
    private readonly ai: AiPort,
    private readonly freePool: FreeModelPoolService,
    @Optional() private readonly telemetry?: DecisionTelemetryService,
  ) {}

  createModel(inputPolicy: CognitivePolicy, operation: CognitiveOperation, context: InvocationContext, validateOutput?: OutputValidator): LanguageModelV3 {
    const policy = parseRuntimeCognitivePolicy(inputPolicy);
    return {
      specificationVersion: 'v3',
      provider: 'cognitive-runtime',
      modelId: `policy:${operation}`,
      supportedUrls: {},
      doGenerate: (params) =>
        withCognitivePolicy(policy, () =>
          this.execute(policy, operation, context, params, async (model, timedParams, clock) => {
            const result = await clock.wait(model.doGenerate(timedParams));
            if (result.finishReason.unified === 'error') throw new Error('cognitive_engine_generation_failed');
            if (validateOutput) {
              const text = result.content
                .filter((part) => part.type === 'text')
                .map((part) => part.text)
                .join('');
              await clock.wait(this.validateOutput(text, validateOutput));
            } else if (!result.content.some((part) => part.type === 'tool-call' || (part.type === 'text' && part.text.trim())))
              throw new Error('cognitive_engine_empty_output');
            return { result, streaming: false };
          }),
        ),
      doStream: (params) =>
        withCognitivePolicy(policy, () =>
          this.execute(policy, operation, context, params, async (model, timedParams, clock, engine, effectiveOperation, invocationContext) => {
            if (validateOutput) throw new CognitiveOperationUnsupportedError(effectiveOperation, 'streaming_validation_unsupported', engine);
            const result = await clock.wait(model.doStream(timedParams));
            const reader = result.stream.getReader();
            const buffered: LanguageModelV3StreamPart[] = [];
            try {
              while (true) {
                const next = await clock.wait(reader.read());
                if (next.done) throw new Error('cognitive_engine_empty_output');
                assertHealthyStreamPart(next.value);
                if (next.value.type === 'finish') throw new Error('cognitive_engine_empty_output');
                buffered.push(next.value);
                if (isVisibleStreamOutput(next.value)) break;
              }
            } catch (error) {
              void reader.cancel(error).catch(() => {});
              reader.releaseLock();
              throw error;
            }
            return {
              result: { ...result, stream: this.observeStream(reader, buffered, clock, effectiveOperation, engine, invocationContext) },
              streaming: true,
            };
          }),
        ),
    };
  }

  /** Semantic validation belongs to the attempt, before completion or any caller-owned effect. */
  private async validateOutput(text: string, validate: OutputValidator): Promise<void> {
    try {
      await validate(text);
    } catch (error) {
      throw new InvalidOutputError(error);
    }
  }

  private async execute<T>(
    policy: CognitivePolicy,
    operation: CognitiveOperation,
    context: InvocationContext,
    params: LanguageModelV3CallOptions,
    invoke: (
      model: LanguageModelV3,
      params: LanguageModelV3CallOptions,
      clock: ReturnType<typeof deadline>,
      engine: CognitiveEngineRef,
      effectiveOperation: CognitiveOperation,
      invocationContext: InvocationContext,
    ) => Promise<{ result: T; streaming: boolean }>,
  ): Promise<T> {
    params.abortSignal?.throwIfAborted();
    const route = policy.routes[operation];
    if (!route?.engines.length) throw new CognitiveOperationUnsupportedError(operation, 'operation_disabled');
    for (let index = 0; index < route.engines.length; index++) {
      const engine = route.engines[index];
      for (let attempt = 0; attempt <= route.maxRetries; attempt++) {
        const clock = deadline(route.timeoutMs, params.abortSignal);
        let invocationContext: InvocationContext = { ...context, engineName: undefined };
        try {
          const value = await withConfiguredInvocation(engine, operation, async () => {
            const entity = engine.kind === 'model' ? await clock.wait(this.models.findOne({ where: { id: engine.id }, relations: { provider: true } })) : null;
            invocationContext = { ...context, engineName: entity?.name };
            await this.record(operation, engine, invocationContext, 'requested');
            const model = await clock.wait(this.resolve(policy, operation, engine, Boolean(params.tools?.length), entity));
            return invoke(model, { ...params, abortSignal: clock.signal }, clock, engine, operation, invocationContext);
          });
          if (!value.streaming) {
            clock.close();
            await this.record(operation, engine, invocationContext, 'completed');
          }
          return value.result;
        } catch (error) {
          clock.close();
          params.abortSignal?.throwIfAborted();
          const trigger: CognitiveFallbackTrigger =
            error instanceof EngineTimeoutError
              ? 'timeout'
              : error instanceof InvalidOutputError
                ? 'invalid_decision'
                : error instanceof CognitiveOperationUnsupportedError
                  ? 'unsupported'
                  : 'error';
          await this.record(operation, engine, invocationContext, 'rejected', trigger);
          if (!route.fallbackOn.includes(trigger)) throw error;
          if (attempt < route.maxRetries && trigger !== 'unsupported') {
            await this.record(operation, engine, invocationContext, 'retry', trigger);
            continue;
          }
          const destination = route.engines[index + 1];
          if (!destination) {
            if (route.escalateTo) {
              await this.telemetry?.recordCognitiveOperation({
                ...invocationContext,
                operation,
                engine,
                escalationOperation: route.escalateTo,
                source: 'explicit',
                outcome: 'escalated',
                reason: trigger,
              });
              return this.execute(policy, route.escalateTo, context, params, invoke);
            }
            throw error;
          }
          await this.telemetry?.recordCognitiveOperation({
            ...invocationContext,
            operation,
            engine,
            destination,
            source: 'explicit',
            outcome: 'fallback',
            reason: trigger,
          });
          break;
        }
      }
    }
    throw new CognitiveOperationUnsupportedError(operation, 'route_exhausted');
  }

  private async resolve(
    policy: CognitivePolicy,
    operation: CognitiveOperation,
    ref: CognitiveEngineRef,
    requiresTools: boolean,
    entity: ModelEntity | null,
  ): Promise<LanguageModelV3> {
    if (policy.deniedEngines.some((denied) => denied.kind === ref.kind && denied.id === ref.id))
      throw new CognitiveOperationUnsupportedError(operation, 'engine_denied', ref);
    if (ref.kind !== 'model') throw new CognitiveOperationUnsupportedError(operation, 'model_operation_requires_model_adapter', ref);
    if (!entity?.provider) throw new CognitiveOperationUnsupportedError(operation, 'engine_unavailable', ref);
    // The umbrella "Lilka Free" model is a routing facade: resolve it into an
    // ephemeral policy over the current free pool and return a nested router
    // model. The pool never contains the umbrella itself, so this cannot recurse.
    if (entity.provider.name === ProviderName.LILKA_FREE) {
      return this.createFreeModel(operation, requiresTools);
    }
    const unavailableReason = languageModelProviderUnavailableReason(entity.provider.name);
    if (unavailableReason) throw new CognitiveOperationUnsupportedError(operation, unavailableReason, ref);
    if (!supportsCognitiveOperation({ ref, name: entity.name, capabilities: modelCognitiveCapabilities(entity) }, operation, policy.controller)) {
      throw new CognitiveOperationUnsupportedError(operation, 'capability_unsupported', ref);
    }
    if (policy.routes[operation]?.minConfidence !== undefined) throw new CognitiveOperationUnsupportedError(operation, 'confidence_unsupported', ref);
    if (requiresTools && !entity.supportsTools) throw new CognitiveOperationUnsupportedError(operation, 'tool_calling_unsupported', ref);
    const provider = entity.provider;
    const model = await this.ai.getModelInstanceAsync({
      name: entity.name,
      provider: {
        name: provider.name,
        apiKey: provider.apiKey ?? '',
        baseUrl: provider.baseUrl ?? '',
        authFields: provider.authFields ?? [],
        configurationRequired: provider.configurationRequired,
      },
    });
    if (typeof model === 'string') throw new CognitiveOperationUnsupportedError(operation, 'unresolved_model', ref);
    if (model.specificationVersion === 'v3') return model;
    return wrapProvider({
      languageModelMiddleware: [],
      provider: {
        languageModel: () => model,
        textEmbeddingModel: () => {
          throw new Error('unsupported');
        },
        imageModel: () => {
          throw new Error('unsupported');
        },
      },
    }).languageModel(model.modelId);
  }

  /**
   * Builds a nested router model over the current free pool. Generation/coding
   * routes use the pool's language-model engines; the loop route additionally
   * includes healthy ACP agents (external-loop capable). Fallback is silent by
   * construction — the returned model reports only the final outcome, never the
   * intermediate engine that was tried. An empty pool yields a model that fails
   * with a friendly, actionable message when invoked, so model selection in the
   * UI keeps working before any free resource is configured.
   */
  private async createFreeModel(operation: CognitiveOperation, requiresTools: boolean): Promise<LanguageModelV3> {
    const pool = await this.freePool.resolvePool();
    const languageModelEngines = pool.filter((engine) => engine.supportsLanguageModel).map((engine) => engine.ref);
    const acpEngines = pool.filter((engine) => !engine.supportsLanguageModel).map((engine) => engine.ref);
    const engines = operation === 'loop' ? [...languageModelEngines, ...acpEngines] : languageModelEngines;

    if (!engines.length) return this.emptyFreePoolModel(operation);

    const policy = CognitivePolicySchema.parse({
      version: 1,
      controller: 'generative',
      routes: {
        [operation]: {
          engines,
          fallbackOn: ['error', 'timeout', 'unsupported'],
          onUnsupported: 'skip',
        },
      },
    } satisfies Partial<CognitivePolicy> as CognitivePolicy);

    // requiresTools is honored by the nested resolve() of each concrete engine.
    void requiresTools;
    return this.createModel(policy, operation, {});
  }

  /** A LanguageModelV3 that fails clearly when no free resource is configured. */
  private emptyFreePoolModel(operation: CognitiveOperation): LanguageModelV3 {
    const fail = (): never => {
      throw new Error(
        'Nenhum recurso grátis configurado. Abra "Configurar Lilka Free" para conectar contas, instalar agentes ACP ou adicionar chaves de API de tiers gratuitos.',
      );
    };
    return {
      specificationVersion: 'v3',
      provider: 'lilka-free',
      modelId: `lilka-free:${operation}:empty`,
      supportedUrls: {},
      doGenerate: async () => fail(),
      doStream: async () => fail(),
    };
  }

  private observeStream(
    reader: ReadableStreamDefaultReader<LanguageModelV3StreamPart>,
    buffered: LanguageModelV3StreamPart[],
    clock: ReturnType<typeof deadline>,
    operation: CognitiveOperation,
    engine: CognitiveEngineRef,
    context: InvocationContext,
  ): LanguageModelV3StreamResult['stream'] {
    let finished = false;
    let hasAnswer = false;
    const close = () => {
      if (!finished) {
        finished = true;
        clock.close();
        reader.releaseLock();
      }
    };
    return new ReadableStream({
      pull: async (controller) => {
        try {
          clock.signal.throwIfAborted();
          const bufferedPart = buffered.shift();
          const next = bufferedPart ? { done: false, value: bufferedPart } : await clock.wait(reader.read());
          if (next.done) {
            if (!hasAnswer) throw new Error('cognitive_engine_empty_output');
            close();
            await this.record(operation, engine, context, 'completed');
            controller.close();
            return;
          }
          assertHealthyStreamPart(next.value);
          hasAnswer ||= isStreamAnswer(next.value);
          if (next.value.type === 'finish' && !hasAnswer) throw new Error('cognitive_engine_empty_output');
          controller.enqueue(next.value);
        } catch (error) {
          void reader.cancel(error).catch(() => {});
          close();
          await this.record(operation, engine, context, 'rejected', error instanceof EngineTimeoutError ? 'timeout_after_output' : 'error_after_output');
          controller.error(error);
        }
      },
      cancel: async (reason) => {
        clock.cancel(reason);
        void reader.cancel(reason).catch(() => {});
        close();
        await this.record(operation, engine, context, 'rejected', 'cancelled');
      },
    });
  }

  private record(
    operation: CognitiveOperation,
    engine: CognitiveEngineRef,
    context: InvocationContext,
    outcome: 'requested' | 'completed' | 'rejected' | 'retry',
    reason?: string,
  ) {
    return this.telemetry?.recordCognitiveOperation({ ...context, operation, engine, source: 'explicit', outcome, reason });
  }
}
