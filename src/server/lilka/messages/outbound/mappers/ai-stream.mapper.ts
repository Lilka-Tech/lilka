import { Injectable } from '@nestjs/common';
import {
  type CallSettings,
  type LanguageModel,
  type LanguageModelUsage,
  type ModelMessage,
  type ProviderMetadata,
  type TextStreamPart,
  type ToolSet,
} from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import type {
  AssistantGenerationResult,
  DomainLanguageModelUsage,
  DomainProviderMetadata,
  MessageStreamChunk,
  StoredStreamPart,
  SubagentGenerationResult,
} from '@/server/shared/types/message-generation.type';
import type { MidGenerationCompactionService } from '../../domain/services/mid-generation-compaction.service';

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
  contextWindow?: number | null;
  toolChoice?: 'auto' | 'none' | 'required' | { type: 'tool'; toolName: string };
  activeTools?: string[];
};

/** Max LLM steps per streamText invocation. Compaction restarts the stream when context fills. */
export const MAX_AGENT_STREAM_STEPS = 1_000;

export type AiStreamResult = {
  readonly fullStream: AsyncIterable<TextStreamPart<ToolSet>>;
  readonly text: PromiseLike<string>;
};

const CONTEXT_WINDOW_THRESHOLD = 0.7;
const DEFAULT_OUTPUT_RESERVE_TOKENS = 1_024;
const FIXED_PROVIDER_OVERHEAD_TOKENS = 256;

export class AiContextBudgetExceededError extends Error {
  constructor(
    readonly estimatedInputTokens: number,
    readonly safeInputTokens: number,
  ) {
    super(`AI_CONTEXT_BUDGET_EXCEEDED: estimated ${estimatedInputTokens} input tokens, safe budget ${safeInputTokens}`);
    this.name = 'AiContextBudgetExceededError';
  }
}

@Injectable()
export class AiStreamMapper {
  constructor(
    @InjectPinoLogger(AiStreamMapper.name)
    private readonly logger: PinoLogger,
  ) {}

  createState(): AiStreamState {
    return { accumulatedText: '', streamParts: [] };
  }

  async buildStreamResult(input: BuildStreamResultInput): Promise<AiStreamResult> {
    const { stepCountIs, streamText } = await loadAiRuntime();
    this.assertWithinPreflightBudget(input);
    const contextWindow = input.contextWindow;
    const safeInputTokens = contextWindow ? this.safeInputBudget(input) : undefined;
    const contextStop = safeInputTokens
      ? ({ steps }: { steps: Array<{ usage?: LanguageModelUsage }> }) =>
          (steps.at(-1)?.usage?.inputTokens ?? this.estimateInputTokens(input)) >= safeInputTokens
      : undefined;
    return streamText({
      ...input.settings,
      model: input.model,
      ...(input.providerOptions ?? {}),
      ...((input.sendSystemPrompt ?? true) && input.systemPrompt ? { system: input.systemPrompt } : {}),
      messages: input.messages,
      tools: input.tools,
      stopWhen: [
        stepCountIs(MAX_AGENT_STREAM_STEPS),
        ...(contextStop ? [contextStop] : []),
        ({ steps }) => {
          const last = steps.at(-1) as { toolResults?: Array<{ toolName?: string; output?: unknown; result?: unknown }> } | undefined;
          return (
            last?.toolResults?.some((result) => {
              if (result.toolName !== 'finish_task_with_status') return false;
              const output = (result.output ?? result.result) as { success?: unknown } | null;
              return output?.success === true;
            }) ?? false
          );
        },
      ],
      ...(input.toolChoice ? { toolChoice: input.toolChoice } : {}),
      ...(input.activeTools?.length ? { activeTools: input.activeTools } : {}),
    });
  }

  async *streamWithCompaction(input: {
    buildInput: BuildStreamResultInput;
    compactionService: MidGenerationCompactionService;
    userPrompt: string;
    taskId?: string;
    stepId?: string | null;
    modelMetadata?: Record<string, unknown> | null;
  }): AsyncGenerator<TextStreamPart<ToolSet>> {
    const { buildInput, compactionService, userPrompt } = input;
    const contextWindow = buildInput.contextWindow;

    if (!contextWindow || contextWindow <= 0) {
      const result = await this.buildStreamResult(buildInput);
      yield* result.fullStream;
      return;
    }

    const compactionThreshold = this.safeInputBudget(buildInput);
    let currentMessages = buildInput.messages;
    let currentSystemPrompt = buildInput.systemPrompt;
    let compactionIteration = 0;

    while (true) {
      const result = await this.buildStreamResult({
        ...buildInput,
        messages: currentMessages,
        systemPrompt: currentSystemPrompt,
      });

      let shouldCompact = false;
      const accumulatedSteps: StoredStreamPart[] = [];
      let terminalChunk: TextStreamPart<ToolSet> | undefined;
      const terminalToolCallIds = new Set<string>();
      let terminalOutcomeAccepted = false;

      for await (const chunk of result.fullStream) {
        if (chunk.type === 'finish') terminalChunk = chunk;
        else yield chunk;

        if (chunk.type === 'tool-call' || chunk.type === 'tool-result' || chunk.type === 'tool-error') {
          accumulatedSteps.push(this.toStoredStreamPart(chunk));
        }
        if (chunk.type === 'tool-call' && chunk.toolName === 'finish_task_with_status') terminalToolCallIds.add(chunk.toolCallId);
        if (chunk.type === 'tool-result' && terminalToolCallIds.has(chunk.toolCallId)) {
          const output = chunk.output as { success?: unknown } | null;
          terminalOutcomeAccepted = output?.success === true;
        }
        if (chunk.type === 'finish-step') {
          const inputTokens = chunk.usage?.inputTokens ?? this.estimateInputTokens({ ...buildInput, messages: currentMessages });
          if (!terminalOutcomeAccepted && inputTokens >= compactionThreshold && accumulatedSteps.length > 0) {
            shouldCompact = true;
          }
        }
      }

      if (!shouldCompact) {
        if (terminalChunk) yield terminalChunk;
        return;
      }

      this.logger.info(
        `Context window threshold reached, compacting: ${JSON.stringify({
          threshold: compactionThreshold,
          accumulatedSteps: accumulatedSteps.length,
        })}`,
      );

      const compactionResult = await compactionService.compact({
        model: buildInput.model,
        systemPrompt: currentSystemPrompt ?? '',
        userPrompt,
        steps: accumulatedSteps,
        contextWindow,
        taskId: input.taskId,
        stepId: input.stepId,
        modelMetadata: input.modelMetadata,
        compactionIteration: ++compactionIteration,
      });

      currentMessages = await this.buildCompactedMessages(compactionResult.summary, compactionResult.retainedSteps, userPrompt);
      currentSystemPrompt = buildInput.systemPrompt;
    }
  }

  async buildCompactedMessages(summary: string, steps: StoredStreamPart[], userPrompt: string): Promise<ModelMessage[]> {
    const { modelMessageSchema } = await loadAiRuntime();
    const messages: ModelMessage[] = [];
    messages.push({ role: 'assistant', content: `[CONTEXT CHECKPOINT]\n${summary}` });
    const calls = new Map<string, { toolName: string; input: unknown }>();
    const results = new Map<string, { toolName: string; output: { type: 'text' | 'error-text'; value: string } }>();
    for (const step of steps) {
      if (step.type === 'tool-call') {
        const { toolCallId, toolName, input } = step as { toolCallId?: string; toolName?: string; input?: unknown };
        if (toolCallId && toolName) calls.set(toolCallId, { toolName, input: input ?? {} });
      } else if (step.type === 'tool-result' || step.type === 'tool-error') {
        const { toolCallId, toolName } = step as { toolCallId?: string; toolName?: string };
        if (!toolCallId || !toolName) continue;
        const rawOutput = step.type === 'tool-result' ? (step as { output?: unknown }).output : (step as { error?: unknown }).error;
        const value = typeof rawOutput === 'string' ? rawOutput : JSON.stringify(rawOutput ?? null);
        results.set(toolCallId, { toolName, output: { type: step.type === 'tool-result' ? 'text' : 'error-text', value } });
      }
    }
    for (const [toolCallId, call] of calls) {
      const result = results.get(toolCallId);
      if (!result || result.toolName !== call.toolName) continue;
      messages.push({ role: 'assistant', content: [{ type: 'tool-call', toolCallId, toolName: call.toolName, input: call.input }] });
      messages.push({ role: 'tool', content: [{ type: 'tool-result', toolCallId, toolName: call.toolName, output: result.output }] });
    }
    messages.push({ role: 'user', content: userPrompt });
    for (const message of messages) {
      const validation = modelMessageSchema.safeParse(message);
      if (!validation.success) throw new Error(`AI_COMPACTED_MESSAGE_INVALID: ${validation.error.message}`);
    }
    return messages;
  }

  private assertWithinPreflightBudget(input: BuildStreamResultInput): void {
    if (!input.contextWindow || input.contextWindow <= 0) return;
    const safeInputTokens = this.safeInputBudget(input);
    const serialized = JSON.stringify({
      system: input.sendSystemPrompt === false ? undefined : input.systemPrompt,
      messages: input.messages,
      tools: Object.fromEntries(
        Object.entries(input.tools).map(([name, value]) => {
          const tool = value as { description?: string; inputSchema?: unknown; parameters?: unknown };
          return [name, { description: tool.description, inputSchema: tool.inputSchema ?? tool.parameters }];
        }),
      ),
      providerOptions: input.providerOptions,
    });
    // A conservative fallback for providers that do not expose a tokenizer or
    // omit usage (notably local OpenAI-compatible servers). Three UTF-16 code
    // units per token avoids the optimistic English-only chars/4 assumption.
    const estimatedInputTokens = Math.ceil(serialized.length / 3);
    if (estimatedInputTokens > safeInputTokens) throw new AiContextBudgetExceededError(estimatedInputTokens, safeInputTokens);
  }

  private safeInputBudget(input: BuildStreamResultInput): number {
    const contextWindow = input.contextWindow ?? 0;
    const configuredOutput = typeof input.settings.maxOutputTokens === 'number' ? input.settings.maxOutputTokens : DEFAULT_OUTPUT_RESERVE_TOKENS;
    const outputReserve = Math.max(256, Math.min(configuredOutput, Math.floor(contextWindow * 0.25)));
    return Math.max(1, Math.floor(contextWindow * CONTEXT_WINDOW_THRESHOLD) - outputReserve - FIXED_PROVIDER_OVERHEAD_TOKENS);
  }

  private estimateInputTokens(input: BuildStreamResultInput): number {
    const serialized = JSON.stringify({
      system: input.sendSystemPrompt === false ? undefined : input.systemPrompt,
      messages: input.messages,
      tools: Object.keys(input.tools),
      providerOptions: input.providerOptions,
    });
    return Math.ceil(serialized.length / 3);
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
      ? ({ ...(value as Record<string, unknown>), occurredAt: new Date().toISOString() } as unknown as StoredStreamPart)
      : { type: 'unknown', value, occurredAt: new Date().toISOString() };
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
