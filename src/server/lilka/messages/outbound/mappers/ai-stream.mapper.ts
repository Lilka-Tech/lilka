import { Injectable } from '@nestjs/common';
import {
  type CallSettings,
  type LanguageModel,
  type LanguageModelUsage,
  type ModelMessage,
  type ProviderMetadata,
  stepCountIs,
  streamText,
  type TextStreamPart,
  type ToolSet,
} from 'ai';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import type {
  AssistantGenerationResult,
  DomainLanguageModelUsage,
  DomainProviderMetadata,
  MessageStreamChunk,
  StoredStreamPart,
  SubagentGenerationResult,
} from '@/server/shared/types/message-generation.type';

export type AiStreamState = {
  accumulatedText: string;
  streamParts: StoredStreamPart[];
  usage?: DomainLanguageModelUsage;
  finishReason?: string;
  providerMetadata?: DomainProviderMetadata;
};

export type BuildStreamResultInput = {
  settings: CallSettings;
  model: LanguageModel;
  messages: ModelMessage[];
  tools: ToolSet;
  systemPrompt?: string;
  sendSystemPrompt?: boolean;
  providerOptions?: Record<string, unknown>;
};

export type AiStreamResult = {
  readonly fullStream: AsyncIterable<TextStreamPart<ToolSet>>;
  readonly text: PromiseLike<string>;
};

export const MAX_AGENT_STREAM_STEPS = 100;

@Injectable()
export class AiStreamMapper {
  createState(): AiStreamState {
    return { accumulatedText: '', streamParts: [] };
  }

  buildStreamResult(input: BuildStreamResultInput): AiStreamResult {
    return streamText({
      ...input.settings,
      model: input.model,
      ...(input.providerOptions ?? {}),
      ...((input.sendSystemPrompt ?? true) && input.systemPrompt ? { system: input.systemPrompt } : {}),
      messages: input.messages,
      tools: input.tools,
      stopWhen: stepCountIs(MAX_AGENT_STREAM_STEPS),
    });
  }

  normalizeChunk(chunk: TextStreamPart<ToolSet>): MessageStreamChunk {
    if (chunk.type === 'text-delta') return { type: 'text-delta', text: chunk.text };
    if (chunk.type === 'reasoning-delta') return { type: 'reasoning-delta', text: chunk.text };
    if (chunk.type === 'tool-call') return { type: 'tool-call', toolCallId: chunk.toolCallId, toolName: chunk.toolName, input: chunk.input };
    if (chunk.type === 'tool-result') return { type: 'tool-result', toolCallId: chunk.toolCallId, toolName: chunk.toolName, output: chunk.output };
    if (chunk.type === 'tool-error') return { type: 'tool-error', toolCallId: chunk.toolCallId, toolName: chunk.toolName, error: chunk.error };
    if (chunk.type === 'finish') {
      return {
        type: 'finish',
        finishReason: chunk.finishReason,
        totalUsage: this.toDomainUsage(chunk.totalUsage),
        providerMetadata: this.toDomainProviderMetadata((chunk as { providerMetadata?: ProviderMetadata }).providerMetadata),
      };
    }
    if (chunk.type === 'finish-step') {
      return {
        type: 'finish-step',
        finishReason: chunk.finishReason,
        usage: this.toDomainUsage(chunk.usage),
        providerMetadata: this.toDomainProviderMetadata(chunk.providerMetadata),
      };
    }
    if (chunk.type === 'error') return { type: 'error', error: chunk.error };
    return { type: 'stream-event', eventType: chunk.type };
  }

  captureChunk(chunk: TextStreamPart<ToolSet>, state: AiStreamState): void {
    state.streamParts.push(this.toStoredStreamPart(chunk));
    if (chunk.type === 'text-delta') {
      state.accumulatedText += chunk.text;
      return;
    }
    if (chunk.type === 'finish') {
      state.usage = LanguageModelUsageHelper.add(state.usage, this.toDomainUsage(chunk.totalUsage));
      state.finishReason = chunk.finishReason;
      state.providerMetadata = state.providerMetadata ?? this.toDomainProviderMetadata((chunk as { providerMetadata?: ProviderMetadata }).providerMetadata);
      return;
    }
    if (chunk.type === 'finish-step') {
      state.finishReason = state.finishReason ?? chunk.finishReason;
      state.providerMetadata = state.providerMetadata ?? this.toDomainProviderMetadata(chunk.providerMetadata);
    }
  }

  captureFallbackText(text: string, state: AiStreamState): TextStreamPart<ToolSet> {
    state.accumulatedText = text;
    const chunk = { type: 'text-delta', id: 'fallback', text } as TextStreamPart<ToolSet>;
    state.streamParts.push(this.toStoredStreamPart(chunk));
    return chunk;
  }

  captureSubagentResult(state: AiStreamState, result: SubagentGenerationResult): void {
    state.accumulatedText += `\n[Subagent result]: ${result.text}\n`;
    state.usage = LanguageModelUsageHelper.add(state.usage, result.usage);
    state.providerMetadata = state.providerMetadata ?? result.providerMetadata;
  }

  toGenerationResult(state: AiStreamState): AssistantGenerationResult {
    return {
      text: state.accumulatedText,
      streamParts: state.streamParts,
      usage: state.usage,
      finishReason: state.finishReason,
      providerMetadata: state.providerMetadata,
    };
  }

  toStoredStreamPart(chunk: TextStreamPart<ToolSet>): StoredStreamPart {
    const value = chunk as unknown;
    return value && typeof value === 'object' && typeof (value as { type?: unknown }).type === 'string'
      ? ({ ...(value as Record<string, unknown>) } as StoredStreamPart)
      : { type: 'unknown', value };
  }

  toDomainUsage(usage?: LanguageModelUsage): DomainLanguageModelUsage | undefined {
    if (!usage) return undefined;
    return {
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      totalTokens: usage.totalTokens,
      reasoningTokens: usage.reasoningTokens,
      cachedInputTokens: usage.cachedInputTokens,
    };
  }

  toDomainProviderMetadata(metadata?: ProviderMetadata): DomainProviderMetadata | undefined {
    return metadata ? ({ ...metadata } as DomainProviderMetadata) : undefined;
  }
}
