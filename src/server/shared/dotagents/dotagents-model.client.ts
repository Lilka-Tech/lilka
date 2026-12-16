import type { LanguageModel, ModelMessage } from 'ai';
import type { z } from 'zod';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import type {
  DotAgentsGenerateObjectRequest,
  DotAgentsGenerateObjectResult,
  DotAgentsGenerateTextRequest,
  DotAgentsGenerateTextResult,
  DotAgentsModelClient,
} from '@/shared/dotagents-sdk';

export interface CreateDotAgentsModelClientInput {
  readonly id: string;
  readonly provider: string;
  readonly getLanguageModel: () => Promise<LanguageModel>;
  readonly defaultSignal?: AbortSignal;
}

type PromptPayload = { system?: string; messages: ModelMessage[]; prompt?: undefined } | { system?: string; prompt: string; messages?: undefined };

function toAiMessages(request: DotAgentsGenerateTextRequest): PromptPayload {
  if (request.messages && request.messages.length > 0) {
    return {
      ...(request.system ? { system: request.system } : {}),
      messages: request.messages.map((item) => ({ role: item.role, content: item.content })),
    };
  }
  return {
    ...(request.system ? { system: request.system } : {}),
    prompt: request.prompt ?? '',
  };
}

function combineSignals(primary?: AbortSignal, fallback?: AbortSignal): AbortSignal | undefined {
  if (primary && fallback) {
    return typeof AbortSignal.any === 'function' ? AbortSignal.any([primary, fallback]) : primary;
  }
  return primary ?? fallback;
}

/**
 * Wraps a resolved LanguageModel into the agnostic `DotAgentsModelClient`
 * interface. Calls the AI SDK directly without re-entering agent lifecycle hooks.
 */
export function createDotAgentsModelClient(input: CreateDotAgentsModelClientInput): DotAgentsModelClient {
  return {
    id: input.id,
    provider: input.provider,

    async generateText(request: DotAgentsGenerateTextRequest): Promise<DotAgentsGenerateTextResult> {
      const sdk = await loadAiRuntime();
      const model = await input.getLanguageModel();
      const abortSignal = combineSignals(request.signal, input.defaultSignal);
      const response = await sdk.generateText({
        model,
        ...toAiMessages(request),
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
        ...(request.maxOutputTokens !== undefined ? { maxOutputTokens: request.maxOutputTokens } : {}),
        ...(abortSignal ? { abortSignal } : {}),
      });
      return {
        text: response.text,
        finishReason: response.finishReason,
        usage: response.usage
          ? {
              inputTokens: response.usage.inputTokens,
              outputTokens: response.usage.outputTokens,
              totalTokens: response.usage.totalTokens,
            }
          : undefined,
      };
    },

    async generateObject<TSchema extends z.ZodType>(
      request: DotAgentsGenerateObjectRequest<TSchema>,
    ): Promise<DotAgentsGenerateObjectResult<z.infer<TSchema>>> {
      const sdk = await loadAiRuntime();
      const model = await input.getLanguageModel();
      const abortSignal = combineSignals(request.signal, input.defaultSignal);
      const response = await sdk.generateText({
        model,
        ...toAiMessages(request),
        output: sdk.Output.object({
          schema: request.schema,
          ...(request.schemaName ? { name: request.schemaName } : {}),
          ...(request.schemaDescription ? { description: request.schemaDescription } : {}),
        }),
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
        ...(request.maxOutputTokens !== undefined ? { maxOutputTokens: request.maxOutputTokens } : {}),
        ...(abortSignal ? { abortSignal } : {}),
      });
      return {
        object: response.output as z.infer<TSchema>,
        finishReason: response.finishReason,
        usage: response.usage
          ? {
              inputTokens: response.usage.inputTokens,
              outputTokens: response.usage.outputTokens,
              totalTokens: response.usage.totalTokens,
            }
          : undefined,
      };
    },

    async *streamText(request: DotAgentsGenerateTextRequest): AsyncIterable<string> {
      const sdk = await loadAiRuntime();
      const model = await input.getLanguageModel();
      const abortSignal = combineSignals(request.signal, input.defaultSignal);
      const stream = sdk.streamText({
        model,
        ...toAiMessages(request),
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
        ...(request.maxOutputTokens !== undefined ? { maxOutputTokens: request.maxOutputTokens } : {}),
        ...(abortSignal ? { abortSignal } : {}),
      });
      for await (const chunk of stream.textStream) {
        yield chunk;
      }
    },
  };
}
