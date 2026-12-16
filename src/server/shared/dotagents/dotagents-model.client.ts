import type { LanguageModel, ModelMessage } from 'ai';
import type { z } from 'zod';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import type {
  DotAgentsContentPart,
  DotAgentsGenerateObjectRequest,
  DotAgentsGenerateObjectResult,
  DotAgentsGenerateTextRequest,
  DotAgentsGenerateTextResult,
  DotAgentsModelClient,
} from '@/shared/dotagents-sdk';
import { combineAbortSignals, type DotAgentsMediaIoPolicy, parseDataUrl, readValidatedMediaFile } from './dotagents-media-storage.helper';

export interface CreateDotAgentsModelClientInput {
  readonly id: string;
  readonly provider: string;
  readonly getLanguageModel: () => Promise<LanguageModel>;
  readonly defaultSignal?: AbortSignal;
  readonly mediaPolicy?: DotAgentsMediaIoPolicy;
}

type PromptPayload = { system?: string; messages: ModelMessage[]; prompt?: undefined } | { system?: string; prompt: string; messages?: undefined };

async function resolvePartBytes(
  part: Exclude<DotAgentsContentPart, { type: 'text' }>,
  mediaPolicy?: DotAgentsMediaIoPolicy,
  fallbackMime = 'application/octet-stream',
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  if (part.dataUrl) {
    const parsed = parseDataUrl(part.dataUrl);
    return { bytes: parsed.bytes, mimeType: part.mimeType ?? parsed.mimeType };
  }
  if (part.base64) {
    return {
      bytes: Uint8Array.from(Buffer.from(part.base64, 'base64')),
      mimeType: part.mimeType ?? fallbackMime,
    };
  }
  if (part.path) {
    if (!mediaPolicy) {
      throw new Error('DOTAGENTS_MEDIA_IO_UNAVAILABLE: Local media path resolution requires a workspace policy.');
    }
    const loaded = await readValidatedMediaFile(part.path, mediaPolicy, part.mimeType ?? fallbackMime);
    return { bytes: loaded.bytes, mimeType: part.mimeType ?? loaded.mimeType };
  }
  throw new Error(`DOTAGENTS_CONTENT_PART_EMPTY: Media part "${part.type}" requires path, dataUrl, or base64.`);
}

async function convertUserParts(
  parts: readonly DotAgentsContentPart[],
  mediaPolicy?: DotAgentsMediaIoPolicy,
): Promise<
  Array<
    | { type: 'text'; text: string }
    | { type: 'image'; image: Uint8Array; mediaType?: string }
    | { type: 'file'; data: Uint8Array; mediaType: string; filename?: string }
  >
> {
  const output: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; image: Uint8Array; mediaType?: string }
    | { type: 'file'; data: Uint8Array; mediaType: string; filename?: string }
  > = [];

  for (const part of parts) {
    if (part.type === 'text') {
      output.push({ type: 'text', text: part.text });
      continue;
    }
    if (part.type === 'image') {
      const loaded = await resolvePartBytes(part, mediaPolicy, 'image/png');
      output.push({ type: 'image', image: loaded.bytes, mediaType: loaded.mimeType });
      continue;
    }
    const fallbackMime = part.type === 'audio' ? 'audio/mpeg' : part.type === 'video' ? 'video/mp4' : part.mimeType;
    const loaded = await resolvePartBytes(part, mediaPolicy, fallbackMime);
    output.push({
      type: 'file',
      data: loaded.bytes,
      mediaType: loaded.mimeType,
      ...('fileName' in part && part.fileName ? { filename: part.fileName } : {}),
    });
  }
  return output;
}

async function toAiMessages(request: DotAgentsGenerateTextRequest, mediaPolicy?: DotAgentsMediaIoPolicy): Promise<PromptPayload> {
  if (request.messages && request.messages.length > 0) {
    const messages: ModelMessage[] = [];
    for (const item of request.messages) {
      if (typeof item.content === 'string') {
        messages.push({ role: item.role, content: item.content });
        continue;
      }
      if (item.role === 'user') {
        messages.push({ role: 'user', content: await convertUserParts(item.content, mediaPolicy) });
        continue;
      }
      const textOnly = item.content
        .filter((part): part is Extract<DotAgentsContentPart, { type: 'text' }> => part.type === 'text')
        .map((part) => part.text)
        .join('\n');
      messages.push({ role: item.role, content: textOnly });
    }
    return {
      ...(request.system ? { system: request.system } : {}),
      messages,
    };
  }
  return {
    ...(request.system ? { system: request.system } : {}),
    prompt: request.prompt ?? '',
  };
}

/**
 * Wraps a resolved LanguageModel into the agnostic `DotAgentsModelClient`
 * interface. Calls the AI SDK directly without re-entering agent lifecycle hooks.
 * Supports both text-only and multimodal (image/audio/video/file) messages.
 */
export function createDotAgentsModelClient(input: CreateDotAgentsModelClientInput): DotAgentsModelClient {
  return {
    id: input.id,
    provider: input.provider,

    async generateText(request: DotAgentsGenerateTextRequest): Promise<DotAgentsGenerateTextResult> {
      const sdk = await loadAiRuntime();
      const model = await input.getLanguageModel();
      const abortSignal = combineAbortSignals(request.signal, input.defaultSignal);
      const payload = await toAiMessages(request, input.mediaPolicy);
      const response = await sdk.generateText({
        model,
        ...payload,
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
      const abortSignal = combineAbortSignals(request.signal, input.defaultSignal);
      const payload = await toAiMessages(request, input.mediaPolicy);
      const response = await sdk.generateText({
        model,
        ...payload,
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
      const abortSignal = combineAbortSignals(request.signal, input.defaultSignal);
      const payload = await toAiMessages(request, input.mediaPolicy);
      const stream = sdk.streamText({
        model,
        ...payload,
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
