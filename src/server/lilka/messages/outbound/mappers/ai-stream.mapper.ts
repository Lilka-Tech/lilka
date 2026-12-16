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
import { findLocalResourceError } from '@/server/shared/helpers/local-resource-error';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import type {
  AssistantGenerationResult,
  ConversationStreamEvent,
  DomainLanguageModelUsage,
  DomainProviderMetadata,
  MessageStreamChunk,
  StoredStreamPart,
  SubagentGenerationResult,
} from '@/server/shared/types/message-generation.type';
import type { GenerationMetrics } from '../../domain/services/generation-metrics';
import type { InstructionBlock } from '../../domain/services/instruction-context';
import type { MidGenerationCompactionService } from '../../domain/services/mid-generation-compaction.service';
import {
  hasAcceptedDiscoverySubmission,
  hasSuccessfulAdvisorTransfer,
  hasSuccessfulCorrelatedToolResult,
  hasSuccessfulTaskHandoff,
} from '../../domain/services/task-control-tool-result';

export type AiStreamState = {
  generationMetrics?: GenerationMetrics;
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
  /** Lilka-owned instruction blocks kept separate from the agent-authored system prompt. */
  instructionBlocks?: InstructionBlock[];
  systemMessageMode?: 'multiple' | 'single' | 'provider-instructions';
  tools: ToolSet;
  systemPrompt?: string;
  sendSystemPrompt?: boolean;
  providerOptions?: Record<string, unknown>;
  contextWindow?: number | null;
  toolChoice?: 'auto' | 'none' | 'required' | { type: 'tool'; toolName: string };
  activeTools?: string[];
  /** A coprocessor choice governs the first SDK step; caller constraints remain persistent. */
  initialToolChoiceOnly?: boolean;
  maxToolSteps?: number;
  stopAfterAcceptedSubmit?: boolean;
  onProviderRequest?: () => Promise<void> | void;
  onStepRequestCaptured?: (payload: { stepIndex: number; requestBody: unknown; capturedAt: string }) => Promise<void> | void;
  recoverFromContextBudget?: (
    error: AiContextBudgetExceededError,
  ) => Promise<
    Pick<BuildStreamResultInput, 'messages' | 'systemPrompt'> & { summary?: string; fallbackUsed?: boolean; modelCallId?: string; checkpointId?: string }
  >;
};

/** Max LLM steps per streamText invocation. Compaction restarts the stream when context fills. */
export const MAX_AGENT_STREAM_STEPS = 1_000;

export type AiStreamResult = {
  readonly fullStream: AsyncIterable<TextStreamPart<ToolSet> | ContextCompactionActivityEvent>;
  readonly text: PromiseLike<string>;
};

export type ContextCompactionActivityEvent = Extract<ConversationStreamEvent, { type: `context-compaction-${string}` }>;

const CONTEXT_WINDOW_THRESHOLD = 0.7;
const DEFAULT_OUTPUT_RESERVE_TOKENS = 1_024;
const FIXED_PROVIDER_OVERHEAD_TOKENS = 256;
const CONSERVATIVE_CHARACTERS_PER_TOKEN = 2.4;

export class AiContextBudgetExceededError extends Error {
  constructor(
    readonly estimatedInputTokens: number,
    readonly safeInputTokens: number,
  ) {
    super(`AI_CONTEXT_BUDGET_EXCEEDED: estimated ${estimatedInputTokens} input tokens, safe budget ${safeInputTokens}`);
    this.name = 'AiContextBudgetExceededError';
  }
}

export class LilkaContextPreparationError extends Error {
  constructor(
    message: string,
    readonly cause: unknown,
  ) {
    super(`LILKA_CONTEXT_PREPARATION_FAILED: ${message}`);
    this.name = 'LilkaContextPreparationError';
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
    let preparedInput = input;
    try {
      this.assertWithinPreflightBudget(preparedInput);
    } catch (error) {
      if (!(error instanceof AiContextBudgetExceededError) || !input.recoverFromContextBudget) throw error;
      const recovered = await input.recoverFromContextBudget(error);
      preparedInput = { ...input, ...recovered, recoverFromContextBudget: undefined };
      try {
        this.assertWithinPreflightBudget(preparedInput);
      } catch (recoveryError) {
        throw new LilkaContextPreparationError('o request continuou acima do limite seguro mesmo depois da compactação automática', recoveryError);
      }
    }
    const contextWindow = preparedInput.contextWindow;
    const safeInputTokens = contextWindow ? this.safeInputBudget(preparedInput) : undefined;
    const contextStop = safeInputTokens
      ? ({ steps }: { steps: Array<{ usage?: LanguageModelUsage }> }) =>
          (steps.at(-1)?.usage?.inputTokens ?? this.estimateInputTokens(preparedInput)) >= safeInputTokens
      : undefined;
    const providerPrompt = this.prepareProviderPrompt(preparedInput);
    await preparedInput.onProviderRequest?.();
    let resourceFailure: Error | undefined;
    const guardedTools: ToolSet = { ...preparedInput.tools };
    for (const [name, tool] of Object.entries(preparedInput.tools)) {
      const execute = tool.execute;
      if (!execute) continue;
      const checkResult = (result: unknown) => {
        const fatal = result && typeof result === 'object' && 'error' in result ? findLocalResourceError(result.error) : undefined;
        if (fatal) {
          resourceFailure = fatal;
          throw fatal;
        }
        return result;
      };
      const recordFailure = (error: unknown) => {
        resourceFailure = findLocalResourceError(error) ?? resourceFailure;
        return error;
      };
      guardedTools[name] = {
        ...tool,
        execute: ((input: unknown, options: unknown) => {
          if (resourceFailure) throw resourceFailure;
          let result: unknown;
          try {
            result = execute.call(tool, input as never, options as never);
          } catch (error) {
            throw recordFailure(error);
          }
          // Streaming tools expose an async iterator; each yielded part is the tool's output
          // stream. Returning that iterator from a plain async wrapper would stringify it to `{}`.
          if (result && typeof result === 'object' && Symbol.asyncIterator in result) {
            const iterable = result as AsyncIterable<unknown>;
            return (async function* () {
              try {
                // The SDK treats the last yielded value as the terminal tool result,
                // so stream producers yield their final output last.
                for await (const part of iterable) {
                  if (resourceFailure) throw resourceFailure;
                  yield checkResult(part);
                }
              } catch (error) {
                throw recordFailure(error);
              }
            })();
          }
          return Promise.resolve(result).then(checkResult, (error) => {
            throw recordFailure(error);
          });
        }) as typeof execute,
      };
    }
    let capturedStepCounter = 0;
    return streamText({
      ...preparedInput.settings,
      model: preparedInput.model,
      ...(providerPrompt.providerOptions ?? {}),
      ...(providerPrompt.system ? { system: providerPrompt.system } : {}),
      messages: providerPrompt.messages,
      tools: guardedTools,
      ...(preparedInput.onStepRequestCaptured
        ? {
            onStepFinish: async (stepResult: { request?: { body?: unknown } }) => {
              const rawBody = stepResult?.request?.body;
              if (rawBody === undefined || rawBody === null) return;
              const stepIndex = capturedStepCounter;
              capturedStepCounter += 1;
              let parsedBody: unknown = rawBody;
              if (typeof rawBody === 'string') {
                try {
                  parsedBody = JSON.parse(rawBody);
                } catch {
                  parsedBody = rawBody;
                }
              }
              try {
                await preparedInput.onStepRequestCaptured?.({
                  stepIndex,
                  requestBody: parsedBody,
                  capturedAt: new Date().toISOString(),
                });
              } catch {
                // Exact transport telemetry must never interrupt model streaming.
              }
            },
          }
        : {}),
      stopWhen: [
        () => {
          if (resourceFailure) throw resourceFailure;
          return false;
        },
        hasSuccessfulAdvisorTransfer,
        hasAcceptedDiscoverySubmission,
        stepCountIs(Math.min(MAX_AGENT_STREAM_STEPS, Math.max(1, preparedInput.maxToolSteps ?? MAX_AGENT_STREAM_STEPS))),
        ...(preparedInput.tools.send_task ? [hasSuccessfulTaskHandoff] : []),
        ...(contextStop ? [contextStop] : []),
        ...(preparedInput.stopAfterAcceptedSubmit
          ? [
              ({
                steps,
              }: {
                steps: Array<{
                  toolCalls?: Array<{ toolName: string; toolCallId: string }>;
                  toolResults?: Array<{ toolName: string; toolCallId: string; output: unknown }>;
                }>;
              }) => {
                const last = steps.at(-1);
                return Boolean(
                  last?.toolCalls?.some(
                    (call) =>
                      call.toolName === 'submit_result' &&
                      last.toolResults?.some(
                        (result) =>
                          result.toolName === call.toolName &&
                          result.toolCallId === call.toolCallId &&
                          result.output &&
                          typeof result.output === 'object' &&
                          (result.output as { accepted?: unknown }).accepted === true,
                      ),
                  ),
                );
              },
            ]
          : []),
      ],
      ...(preparedInput.toolChoice ? { toolChoice: preparedInput.toolChoice } : {}),
      ...(preparedInput.activeTools?.length ? { activeTools: preparedInput.activeTools } : {}),
      ...(preparedInput.initialToolChoiceOnly
        ? {
            prepareStep: ({ stepNumber }: { stepNumber: number }) =>
              stepNumber > 0 ? { toolChoice: 'auto' as const, activeTools: Object.keys(preparedInput.tools) } : undefined,
          }
        : {}),
    });
  }

  /**
   * Several local-model chat templates (including Qwen's) accept exactly one
   * system message and require it to be the first message. The AI SDK renders
   * `system` before `messages`, so fold every Lilka/history system block into
   * that single leading instruction instead of emitting multiple system roles.
   */
  prepareProviderPrompt(input: Pick<BuildStreamResultInput, 'systemPrompt' | 'instructionBlocks' | 'messages' | 'systemMessageMode' | 'providerOptions'>): {
    system?: string;
    messages: ModelMessage[];
    providerOptions?: Record<string, unknown>;
  } {
    const systemContextMessages = (input.instructionBlocks ?? [])
      .filter((block) => block.content.trim())
      .map((block) => ({ role: 'system' as const, content: block.content.trim() }));
    const messages = [...systemContextMessages, ...input.messages];
    const mode = input.systemMessageMode ?? 'single';

    const systemBlocks = [
      input.systemPrompt,
      ...messages
        .filter((message) => message.role === 'system')
        .map((message) => (typeof message.content === 'string' ? message.content : JSON.stringify(message.content))),
    ].filter((block): block is string => Boolean(block?.trim()));

    if (mode === 'multiple') {
      return {
        ...(input.systemPrompt?.trim() ? { system: input.systemPrompt } : {}),
        messages,
        providerOptions: input.providerOptions,
      };
    }

    const combined = systemBlocks.join('\n\n');
    if (mode === 'provider-instructions') {
      const providerOptions = structuredClone(input.providerOptions ?? {});
      const providers = (providerOptions.providerOptions ?? {}) as Record<string, unknown>;
      providerOptions.providerOptions = providers as Record<string, Record<string, string | boolean | number>>;
      providers.openai = { ...((providers.openai as Record<string, unknown>) ?? {}), ...(combined ? { instructions: combined } : {}), store: false };
      return { messages: messages.filter((message) => message.role !== 'system'), providerOptions };
    }

    return {
      ...(combined ? { system: combined } : {}),
      messages: messages.filter((message) => message.role !== 'system'),
      providerOptions: input.providerOptions,
    };
  }

  async *streamWithCompaction(input: {
    buildInput: BuildStreamResultInput;
    compactionService: MidGenerationCompactionService;
    userPrompt: string;
    taskId?: string;
    projectId?: string | null;
    stepId?: string | null;
    modelMetadata?: Record<string, unknown> | null;
  }): AsyncGenerator<TextStreamPart<ToolSet> | ContextCompactionActivityEvent> {
    const { buildInput, compactionService, userPrompt } = input;
    const contextWindow = buildInput.contextWindow;

    if (!contextWindow || contextWindow <= 0) {
      const result = await this.buildStreamResult(buildInput);
      yield* result.fullStream;
      return;
    }

    const compactionThreshold = this.safeInputBudget(buildInput);
    let currentInput = buildInput;
    try {
      this.assertWithinPreflightBudget(currentInput);
    } catch (error) {
      if (!(error instanceof AiContextBudgetExceededError) || !currentInput.recoverFromContextBudget) throw error;
      const activityId = `preflight:${Date.now()}`;
      yield {
        type: 'context-compaction-started',
        activityId,
        scope: 'preflight',
        iteration: 1,
        estimatedInputTokens: error.estimatedInputTokens,
        safeInputTokens: error.safeInputTokens,
      };
      try {
        const recovered = await currentInput.recoverFromContextBudget(error);
        currentInput = this.fitRecoveredInput({ ...currentInput, ...recovered, recoverFromContextBudget: undefined });
        yield {
          type: 'context-compaction-completed',
          activityId,
          scope: 'preflight',
          iteration: 1,
          estimatedInputTokens: this.estimateInputTokens(currentInput),
          safeInputTokens: error.safeInputTokens,
          summary: recovered.summary,
          fallbackUsed: recovered.fallbackUsed,
          modelCallId: recovered.modelCallId,
          checkpointId: recovered.checkpointId,
        };
      } catch (recoveryError) {
        yield {
          type: 'context-compaction-failed',
          activityId,
          scope: 'preflight',
          iteration: 1,
          error: recoveryError instanceof Error ? recoveryError.message : String(recoveryError),
        };
        throw recoveryError;
      }
    }

    let currentMessages = currentInput.messages;
    let currentSystemPrompt = buildInput.systemPrompt;
    let compactionIteration = 0;

    while (true) {
      const result = await this.buildStreamResult({
        ...currentInput,
        messages: currentMessages,
        systemPrompt: currentSystemPrompt,
        recoverFromContextBudget: undefined,
      });

      let shouldCompact = false;
      const accumulatedSteps: StoredStreamPart[] = [];
      let terminalChunk: TextStreamPart<ToolSet> | undefined;

      for await (const chunk of result.fullStream) {
        if (chunk.type === 'finish') terminalChunk = chunk;
        else yield chunk;

        if (chunk.type === 'tool-call' || chunk.type === 'tool-result' || chunk.type === 'tool-error') {
          accumulatedSteps.push(this.toStoredStreamPart(chunk));
        }
        if (chunk.type === 'finish-step') {
          const inputTokens = chunk.usage?.inputTokens ?? this.estimateInputTokens({ ...buildInput, messages: currentMessages });
          if (inputTokens >= compactionThreshold && accumulatedSteps.length > 0) {
            shouldCompact = true;
          }
        }
      }

      const handedOff = accumulatedSteps.some(
        (part) => part.type === 'tool-call' && part.toolName === 'send_task' && hasSuccessfulCorrelatedToolResult(accumulatedSteps, part, 'send_task'),
      );
      if (!shouldCompact || handedOff) {
        if (terminalChunk) yield terminalChunk;
        return;
      }

      this.logger.info(
        `Context window threshold reached, compacting: ${JSON.stringify({
          threshold: compactionThreshold,
          accumulatedSteps: accumulatedSteps.length,
        })}`,
      );

      const iteration = ++compactionIteration;
      const activityId = `mid-generation:${iteration}:${Date.now()}`;
      yield { type: 'context-compaction-started', activityId, scope: 'mid-generation', iteration };
      let compactionResult: Awaited<ReturnType<MidGenerationCompactionService['compact']>>;
      try {
        compactionResult = await compactionService.compact({
          model: buildInput.model,
          userPrompt,
          steps: accumulatedSteps,
          contextWindow,
          taskId: input.taskId,
          projectId: input.projectId,
          stepId: input.stepId,
          modelMetadata: input.modelMetadata,
          compactionIteration: iteration,
        });
        yield {
          type: 'context-compaction-completed',
          activityId,
          scope: 'mid-generation',
          iteration,
          summary: compactionResult.summary,
          fallbackUsed: compactionResult.fallbackUsed,
          modelCallId: compactionResult.modelCallId,
          checkpointId: compactionResult.checkpointId,
        };
      } catch (error) {
        yield {
          type: 'context-compaction-failed',
          activityId,
          scope: 'mid-generation',
          iteration,
          error: error instanceof Error ? error.message : String(error),
        };
        throw error;
      }

      currentMessages = await this.buildCompactedMessages(compactionResult.summary, compactionResult.retainedSteps);
      currentSystemPrompt = buildInput.systemPrompt;
      // Compaction starts another SDK stream, but the initial cognitive choice
      // has already been consumed by this generation. Caller constraints persist.
      if (currentInput.initialToolChoiceOnly) {
        currentInput = { ...currentInput, initialToolChoiceOnly: false, toolChoice: 'auto', activeTools: Object.keys(currentInput.tools) };
      }
    }
  }

  private fitRecoveredInput(input: BuildStreamResultInput): BuildStreamResultInput {
    let candidate = input;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      try {
        this.assertWithinPreflightBudget(candidate);
        return candidate;
      } catch (error) {
        if (!(error instanceof AiContextBudgetExceededError)) throw error;
        const messages = this.reduceHistoricalMessages(candidate.messages);
        if (messages === candidate.messages) {
          throw new LilkaContextPreparationError('o payload mínimo do agente ultrapassa a janela mesmo sem o histórico anterior', error);
        }
        candidate = { ...candidate, messages };
      }
    }
    throw new LilkaContextPreparationError('a redução progressiva do histórico não convergiu para a janela segura', null);
  }

  private reduceHistoricalMessages(messages: ModelMessage[]): ModelMessage[] {
    const currentPromptIndex = messages.findLastIndex((message) => message.role === 'user');
    if (currentPromptIndex <= 0) return messages;
    const history = messages.slice(0, currentPromptIndex);
    const current = messages.slice(currentPromptIndex);
    if (history.length > 1) return [...history.slice(Math.ceil(history.length / 2)), ...current];

    const only = history[0];
    const text = typeof only.content === 'string' ? only.content : JSON.stringify(only.content);
    if (text.length <= 480) return current;
    const target = Math.max(480, Math.floor(text.length * 0.55));
    const headLength = Math.floor(target * 0.25);
    const tailLength = target - headLength;
    const compacted = `${text.slice(0, headLength)}\n[… histórico reduzido automaticamente pelo Lilka …]\n${text.slice(-tailLength)}`;
    return [{ role: only.role, content: compacted } as ModelMessage, ...current];
  }

  async buildCompactedMessages(summary: string, steps: StoredStreamPart[]): Promise<ModelMessage[]> {
    const { modelMessageSchema } = await loadAiRuntime();
    const messages: ModelMessage[] = [];
    messages.push({ role: 'assistant', content: summary });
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
    for (const message of messages) {
      const validation = modelMessageSchema.safeParse(message);
      if (!validation.success) throw new Error(`AI_COMPACTED_MESSAGE_INVALID: ${validation.error.message}`);
    }
    return messages;
  }

  assertWithinPreflightBudget(input: BuildStreamResultInput): void {
    if (!input.contextWindow || input.contextWindow <= 0) return;
    const safeInputTokens = this.safeInputBudget(input);
    const serialized = JSON.stringify({
      system: input.sendSystemPrompt === false ? undefined : input.systemPrompt,
      messages: input.messages,
      instructionContexts: input.instructionBlocks,
      tools: Object.fromEntries(
        Object.entries(input.tools).map(([name, value]) => {
          const tool = value as { description?: string; inputSchema?: unknown; parameters?: unknown };
          return [name, { description: tool.description, inputSchema: tool.inputSchema ?? tool.parameters }];
        }),
      ),
      providerOptions: input.providerOptions,
    });
    // A conservative fallback for providers that do not expose a tokenizer or
    // omit usage (notably local OpenAI-compatible servers). Tool schemas,
    // JSON-heavy protocol history and multilingual prompts can be denser than
    // the previous chars/3 estimate; chars/2.4 keeps those requests inside the
    // real Qwen/LM Studio window and triggers Lilka compaction before provider
    // I/O instead of surfacing a late `Context size has been exceeded` error.
    const estimatedInputTokens = Math.ceil(serialized.length / CONSERVATIVE_CHARACTERS_PER_TOKEN);
    if (estimatedInputTokens > safeInputTokens) throw new AiContextBudgetExceededError(estimatedInputTokens, safeInputTokens);
  }

  private safeInputBudget(input: BuildStreamResultInput): number {
    const contextWindow = input.contextWindow ?? 0;
    const configuredOutput = typeof input.settings.maxOutputTokens === 'number' ? input.settings.maxOutputTokens : DEFAULT_OUTPUT_RESERVE_TOKENS;
    const outputReserve = Math.max(256, Math.min(configuredOutput, Math.floor(contextWindow * 0.25)));
    // The threshold already leaves 30% of the context window unused. Subtracting
    // the output reserve from that threshold again double-counted the safety
    // margin and rejected otherwise valid requests (8192 became only 4454).
    return Math.max(1, Math.min(Math.floor(contextWindow * CONTEXT_WINDOW_THRESHOLD), contextWindow - outputReserve - FIXED_PROVIDER_OVERHEAD_TOKENS));
  }

  private estimateInputTokens(input: BuildStreamResultInput): number {
    const serialized = JSON.stringify({
      system: input.sendSystemPrompt === false ? undefined : input.systemPrompt,
      messages: input.messages,
      instructionContexts: input.instructionBlocks,
      tools: Object.keys(input.tools),
      providerOptions: input.providerOptions,
    });
    return Math.ceil(serialized.length / CONSERVATIVE_CHARACTERS_PER_TOKEN);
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
    state.generationMetrics?.capture(chunk);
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
      providerMetadata: state.generationMetrics
        ? { ...state.providerMetadata, lilkaGenerationMetrics: state.generationMetrics.result() }
        : state.providerMetadata,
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
