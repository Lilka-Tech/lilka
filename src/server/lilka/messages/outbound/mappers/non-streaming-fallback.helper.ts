import type { LanguageModelUsage, ProviderMetadata, TextStreamPart, ToolSet } from 'ai';
import { repairWhitespaceToolCall } from '../../domain/services/tool-call-repair.helper';
import type { AiStreamResult } from './ai-stream.mapper';

type GenerateTextStepLike = {
  text?: string;
  reasoningText?: string;
  reasoning?: string | Array<{ text?: string }>;
  toolCalls?: Array<{ toolCallId: string; toolName: string; input: unknown }>;
  toolResults?: Array<{ toolCallId: string; toolName: string; output: unknown }>;
  finishReason?: string;
  usage?: LanguageModelUsage;
  providerMetadata?: ProviderMetadata;
  request?: { body?: unknown };
  warnings?: unknown[];
};

type GenerateTextResultLike = {
  text?: string;
  finishReason?: string;
  usage?: LanguageModelUsage;
  totalUsage?: LanguageModelUsage;
  providerMetadata?: ProviderMetadata;
};

type GenerateTextFn = (options: Record<string, unknown>) => Promise<GenerateTextResultLike>;

class AsyncPartQueue<T> implements AsyncIterable<T> {
  private readonly buffer: T[] = [];
  private readonly waiters: Array<{ resolve: (result: IteratorResult<T>) => void; reject: (error: unknown) => void }> = [];
  private ended = false;
  private failure: unknown;
  private hasFailure = false;

  push(item: T): void {
    if (this.ended || this.hasFailure) return;
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter.resolve({ value: item, done: false });
      return;
    }
    this.buffer.push(item);
  }

  complete(): void {
    if (this.ended || this.hasFailure) return;
    this.ended = true;
    while (this.waiters.length > 0) {
      this.waiters.shift()?.resolve({ value: undefined as never, done: true });
    }
  }

  fail(error: unknown): void {
    if (this.ended || this.hasFailure) return;
    this.hasFailure = true;
    this.failure = error;
    while (this.waiters.length > 0) {
      this.waiters.shift()?.reject(error);
    }
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        if (this.buffer.length > 0) {
          return Promise.resolve({ value: this.buffer.shift() as T, done: false });
        }
        if (this.hasFailure) return Promise.reject(this.failure);
        if (this.ended) return Promise.resolve({ value: undefined as never, done: true });
        return new Promise<IteratorResult<T>>((resolve, reject) => {
          this.waiters.push({ resolve, reject });
        });
      },
    };
  }
}

function extractStepReasoningText(step: GenerateTextStepLike): string {
  if (typeof step.reasoningText === 'string' && step.reasoningText) return step.reasoningText;
  if (typeof step.reasoning === 'string' && step.reasoning) return step.reasoning;
  if (Array.isArray(step.reasoning)) {
    return step.reasoning
      .map((entry) => (typeof entry?.text === 'string' ? entry.text : ''))
      .filter(Boolean)
      .join('');
  }
  return '';
}

function wrapToolsForLiveStepEvents(
  tools: ToolSet,
  queue: AsyncPartQueue<TextStreamPart<ToolSet>>,
  emittedCalls: Set<string>,
  emittedResults: Set<string>,
): ToolSet {
  const observed: ToolSet = { ...tools };
  let syntheticSeq = 0;

  for (const [name, tool] of Object.entries(tools)) {
    const execute = tool.execute;
    if (!execute) continue;

    observed[name] = {
      ...tool,
      execute: ((toolInput: unknown, toolOptions: { toolCallId?: string } | undefined) => {
        syntheticSeq += 1;
        const callId = toolOptions?.toolCallId ?? `nonstream-${name}-${syntheticSeq}`;
        emittedCalls.add(callId);
        queue.push({ type: 'tool-call', toolCallId: callId, toolName: name, input: toolInput } as TextStreamPart<ToolSet>);

        let raw: unknown;
        try {
          raw = execute.call(tool, toolInput as never, toolOptions as never);
        } catch (error) {
          emittedResults.add(callId);
          queue.push({ type: 'tool-error', toolCallId: callId, toolName: name, error } as TextStreamPart<ToolSet>);
          throw error;
        }

        if (raw && typeof raw === 'object' && Symbol.asyncIterator in raw) {
          const iterable = raw as AsyncIterable<unknown>;
          return (async function* () {
            let lastValue: unknown;
            try {
              for await (const part of iterable) {
                lastValue = part;
                yield part;
              }
              emittedResults.add(callId);
              queue.push({ type: 'tool-result', toolCallId: callId, toolName: name, output: lastValue } as TextStreamPart<ToolSet>);
            } catch (error) {
              emittedResults.add(callId);
              queue.push({ type: 'tool-error', toolCallId: callId, toolName: name, error } as TextStreamPart<ToolSet>);
              throw error;
            }
          })();
        }

        return Promise.resolve(raw).then(
          (output) => {
            emittedResults.add(callId);
            queue.push({ type: 'tool-result', toolCallId: callId, toolName: name, output } as TextStreamPart<ToolSet>);
            return output;
          },
          (error) => {
            emittedResults.add(callId);
            queue.push({ type: 'tool-error', toolCallId: callId, toolName: name, error } as TextStreamPart<ToolSet>);
            throw error;
          },
        );
      }) as typeof execute,
    };
  }

  return observed;
}

function pushUnemittedToolCalls(
  calls: NonNullable<GenerateTextStepLike['toolCalls']>,
  queue: AsyncPartQueue<TextStreamPart<ToolSet>>,
  emittedCalls: Set<string>,
): void {
  for (const call of calls) {
    if (emittedCalls.has(call.toolCallId)) continue;
    emittedCalls.add(call.toolCallId);
    queue.push({ type: 'tool-call', toolCallId: call.toolCallId, toolName: call.toolName, input: call.input } as TextStreamPart<ToolSet>);
  }
}

function pushUnemittedToolResults(
  results: NonNullable<GenerateTextStepLike['toolResults']>,
  queue: AsyncPartQueue<TextStreamPart<ToolSet>>,
  emittedResults: Set<string>,
): void {
  for (const result of results) {
    if (emittedResults.has(result.toolCallId)) continue;
    emittedResults.add(result.toolCallId);
    queue.push({ type: 'tool-result', toolCallId: result.toolCallId, toolName: result.toolName, output: result.output } as TextStreamPart<ToolSet>);
  }
}

function pushStepParts(
  step: GenerateTextStepLike,
  stepIndex: number,
  queue: AsyncPartQueue<TextStreamPart<ToolSet>>,
  emittedCalls: Set<string>,
  emittedResults: Set<string>,
): void {
  queue.push({ type: 'start-step', request: step.request ?? {}, warnings: step.warnings ?? [] } as TextStreamPart<ToolSet>);

  const reasoning = extractStepReasoningText(step);
  if (reasoning) {
    queue.push({ type: 'reasoning-delta', id: `ns-reasoning-${stepIndex}`, text: reasoning } as TextStreamPart<ToolSet>);
  }

  pushUnemittedToolCalls(step.toolCalls ?? [], queue, emittedCalls);
  pushUnemittedToolResults(step.toolResults ?? [], queue, emittedResults);

  if (step.text) {
    queue.push({ type: 'text-delta', id: `ns-text-${stepIndex}`, text: step.text } as TextStreamPart<ToolSet>);
  }

  queue.push({
    type: 'finish-step',
    finishReason: step.finishReason ?? 'stop',
    usage: step.usage,
    providerMetadata: step.providerMetadata,
  } as TextStreamPart<ToolSet>);
}

/**
 * Executes a multi-step generation via non-streaming `generateText` (hitting `:generateContent`
 * instead of SSE) while exposing the exact `AiStreamResult` surface expected by `AiAdapter`.
 * Emits `tool-call` / `tool-result` live around tool execution so idle-timeout pause trackers
 * stay active during long tools such as `wait_for_task`.
 */
export function buildNonStreamingAiResult(params: {
  generateText: GenerateTextFn;
  callOptions: Record<string, unknown>;
  tools: ToolSet;
  onStepCaptured?: (stepResult: { request?: { body?: unknown } }) => Promise<void> | void;
}): AiStreamResult {
  const queue = new AsyncPartQueue<TextStreamPart<ToolSet>>();
  const emittedCalls = new Set<string>();
  const emittedResults = new Set<string>();
  const observedTools = wrapToolsForLiveStepEvents(params.tools, queue, emittedCalls, emittedResults);
  let stepCounter = 0;

  const textPromise = params
    .generateText({
      // biome-ignore lint/style/useNamingConvention: Vercel AI SDK v6 option name.
      experimental_repairToolCall: repairWhitespaceToolCall,
      ...params.callOptions,
      tools: observedTools,
      onStepFinish: async (step: GenerateTextStepLike) => {
        const currentIndex = stepCounter;
        stepCounter += 1;
        await params.onStepCaptured?.(step);
        pushStepParts(step, currentIndex, queue, emittedCalls, emittedResults);
      },
    })
    .then(
      (result) => {
        queue.push({
          type: 'finish',
          finishReason: result.finishReason ?? 'stop',
          rawFinishReason: undefined,
          totalUsage: result.totalUsage ?? result.usage,
          providerMetadata: result.providerMetadata,
        } as unknown as TextStreamPart<ToolSet>);
        queue.complete();
        return result.text ?? '';
      },
      (error) => {
        queue.fail(error);
        throw error;
      },
    );

  // Prevent unhandled rejection warnings when callers consume errors solely via `fullStream`.
  textPromise.catch(() => undefined);

  return {
    fullStream: queue,
    text: textPromise,
  };
}
