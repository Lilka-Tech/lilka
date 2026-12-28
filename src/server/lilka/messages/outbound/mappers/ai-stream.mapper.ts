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
import { DEFAULT_MODEL_TOOL_OUTPUT_MAX_BYTES, pruneStreamChunk, pruneToolOutput } from '@/server/lilka/tools/domain/services/tool-output-pruner';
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
import { subagentVerbOf } from '@/server/shared/types/subagent-control';
import type { GenerationMetrics } from '../../domain/services/generation-metrics';
import type { InstructionBlock } from '../../domain/services/instruction-context';
import type { MidGenerationCompactionService } from '../../domain/services/mid-generation-compaction.service';
import {
  hasAcceptedDiscoverySubmission,
  hasBlockedTaskHandoff,
  hasSuccessfulAdvisorTransfer,
  hasSuccessfulCorrelatedToolResult,
  hasSuccessfulTaskHandoff,
} from '../../domain/services/task-control-tool-result';
import { repairWhitespaceToolCall } from '../../domain/services/tool-call-repair.helper';
import { ToolLoopGuard, type ToolLoopGuardDiagnostics } from '../../domain/services/tool-loop-guard';
import { buildNonStreamingAiResult } from './non-streaming-fallback.helper';

export type AiStreamState = {
  generationMetrics?: GenerationMetrics;
  loopGuardDiagnostics?: ToolLoopGuardDiagnostics;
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
  hasCapturedSendTask?: () => boolean;
  /** Uses non-streaming `generateText` while preserving the `AiStreamResult` contract. */
  preferNonStreaming?: boolean;
  /** Optional shared doom-loop guard instance across compaction restarts or for test inspection. */
  loopGuard?: ToolLoopGuard;
  /** Invoked whenever the loop guard records a warning, circuit-breaker, or stop. */
  onLoopGuardDiagnostics?: (diagnostics: ToolLoopGuardDiagnostics) => void;
  onProviderRequest?: () => Promise<void> | void;
  onStepRequestCaptured?: (payload: { stepIndex: number; requestBody: unknown; capturedAt: string }) => Promise<void> | void;
  pruneStepMessages?: (input: { stepNumber: number; messages: ModelMessage[] }) => Promise<ModelMessage[] | undefined>;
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
  readonly response?: PromiseLike<{ readonly messages?: ReadonlyArray<ModelMessage> }>;
};

export type ContextCompactionActivityEvent = Extract<ConversationStreamEvent, { type: `context-compaction-${string}` }>;

const CONTEXT_WINDOW_THRESHOLD = 0.7;
const MAX_MID_GENERATION_COMPACTIONS = 8;
const MAX_EMPTY_POST_TOOL_STOP_RETRIES = 2;
const DEFAULT_OUTPUT_RESERVE_TOKENS = 1_024;
const EMPTY_POST_TOOL_STOP_NUDGE =
  'Continue executing the user request using the tool results above. Complete any remaining work and provide your final verified summary.';

function hasNonEmptyAssistantContent(content: unknown): boolean {
  if (typeof content === 'string') return content.trim().length > 0;
  if (!Array.isArray(content)) return false;
  return content.some((part) => {
    if (!part || typeof part !== 'object') return false;
    const record = part as { type?: unknown; text?: unknown };
    if (record.type === 'tool-call') return true;
    return record.type === 'text' && typeof record.text === 'string' && record.text.trim().length > 0;
  });
}

async function extractPostToolContinuationMessages(result: AiStreamResult): Promise<ModelMessage[]> {
  if (!result.response) return [];
  const resolved = await Promise.resolve(result.response).catch(() => null);
  const rawMessages = Array.isArray(resolved?.messages) ? [...resolved.messages] : [];
  while (rawMessages.length > 0) {
    const tail = rawMessages[rawMessages.length - 1];
    if (tail.role !== 'assistant' || hasNonEmptyAssistantContent(tail.content)) break;
    rawMessages.pop();
  }
  return rawMessages;
}

function shouldRetryEmptyPostToolStop(input: {
  terminalChunk?: Extract<TextStreamPart<ToolSet>, { type: 'finish' }>;
  lastStepFinishReason?: string;
  sawToolActivity: boolean;
  sawTextInLastStep: boolean;
  handedOff: boolean;
  loopStopped: boolean;
  emptyStopRetries: number;
}): boolean {
  return (
    input.terminalChunk?.finishReason === 'stop' &&
    input.lastStepFinishReason !== 'tool-calls' &&
    input.sawToolActivity &&
    !input.sawTextInLastStep &&
    !input.handedOff &&
    !input.loopStopped &&
    input.emptyStopRetries < MAX_EMPTY_POST_TOOL_STOP_RETRIES
  );
}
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
    const { generateText, stepCountIs, streamText } = await loadAiRuntime();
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
    const loopGuard = preparedInput.loopGuard ?? new ToolLoopGuard();
    const reportDiagnostics = () => preparedInput.onLoopGuardDiagnostics?.(loopGuard.getDiagnostics());
    const effectiveTools =
      preparedInput.activeTools?.length && !preparedInput.initialToolChoiceOnly
        ? Object.fromEntries(Object.entries(preparedInput.tools).filter(([name]) => preparedInput.activeTools!.includes(name)))
        : preparedInput.tools;
    const guardedTools = wrapToolsWithGuards(effectiveTools, {
      loopGuard,
      getResourceFailure: () => resourceFailure,
      setResourceFailure: (fatal) => {
        resourceFailure = fatal;
      },
      reportDiagnostics,
    });
    const captureStepRequest = createStepRequestCapturer(preparedInput.onStepRequestCaptured);

    const isSendTaskOnlyRestriction =
      preparedInput.activeTools?.length === 1 && preparedInput.activeTools[0] === 'send_task' && !preparedInput.initialToolChoiceOnly;
    const callOptions = {
      ...preparedInput.settings,
      model: preparedInput.model,
      ...(providerPrompt.providerOptions ?? {}),
      ...(providerPrompt.system ? { system: providerPrompt.system } : {}),
      messages: providerPrompt.messages,
      tools: guardedTools,
      // biome-ignore lint/style/useNamingConvention: Vercel AI SDK v6 option name.
      experimental_repairToolCall: repairWhitespaceToolCall,
      ...(captureStepRequest ? { onStepFinish: captureStepRequest } : {}),
      stopWhen: [
        () => {
          if (resourceFailure) throw resourceFailure;
          if (loopGuard.shouldStop()) {
            reportDiagnostics();
            this.logger?.warn(`Tool loop guard stopped runaway generation: ${JSON.stringify(loopGuard.getDiagnostics())}`);
            return true;
          }
          return false;
        },
        hasSuccessfulAdvisorTransfer,
        hasAcceptedDiscoverySubmission,
        stepCountIs(Math.min(MAX_AGENT_STREAM_STEPS, Math.max(1, preparedInput.maxToolSteps ?? MAX_AGENT_STREAM_STEPS))),
        ...(hasSendTaskTool(preparedInput.tools) ? [hasSuccessfulSendTaskStepHandoff] : []),
        ...(isSendTaskOnlyRestriction ? [hasBlockedTaskHandoff] : []),
        ...(preparedInput.hasCapturedSendTask ? [() => Boolean(preparedInput.hasCapturedSendTask?.())] : []),
        ...(contextStop ? [contextStop] : []),
        ...(preparedInput.stopAfterAcceptedSubmit ? [hasAcceptedSubmitResult] : []),
      ],
      ...(preparedInput.toolChoice ? { toolChoice: preparedInput.toolChoice } : {}),
      ...(preparedInput.activeTools?.length ? { activeTools: preparedInput.activeTools } : {}),
      ...(preparedInput.initialToolChoiceOnly || preparedInput.pruneStepMessages
        ? {
            prepareStep: async ({ stepNumber, messages: stepMessages }: { stepNumber: number; messages: ModelMessage[] }) => {
              const overrides: Record<string, unknown> = {};
              if (preparedInput.initialToolChoiceOnly && stepNumber > 0) {
                overrides.toolChoice = 'auto' as const;
                overrides.activeTools = Object.keys(preparedInput.tools);
              }
              if (preparedInput.pruneStepMessages && stepNumber > 0 && Array.isArray(stepMessages) && stepMessages.length > 0) {
                const pruned = await preparedInput.pruneStepMessages({ stepNumber, messages: stepMessages });
                if (pruned) overrides.messages = pruned;
              }
              return Object.keys(overrides).length > 0 ? overrides : undefined;
            },
          }
        : {}),
    };

    if (preparedInput.preferNonStreaming) {
      return buildNonStreamingAiResult({
        generateText: (opts) => generateText(opts as Parameters<typeof generateText>[0]),
        callOptions,
        tools: guardedTools,
        onStepCaptured: captureStepRequest,
      });
    }

    return streamText(callOptions);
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
    const messages = [...systemContextMessages, ...boundOutboundModelMessages(input.messages)];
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
    compactionService: Pick<MidGenerationCompactionService, 'compact'>;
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
    const loopGuard = buildInput.loopGuard ?? new ToolLoopGuard();
    let currentInput: BuildStreamResultInput = { ...buildInput, loopGuard };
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
    let currentSystemPrompt = currentInput.systemPrompt;
    let compactionIteration = 0;
    let emptyStopRetries = 0;

    while (true) {
      const result = await this.buildStreamResult({
        ...currentInput,
        messages: currentMessages,
        systemPrompt: currentSystemPrompt,
        recoverFromContextBudget: undefined,
      });

      let crossedThreshold = false;
      let lastStepFinishReason: string | undefined;
      let sawTextInLastStep = false;
      let sawToolActivity = false;
      const accumulatedSteps: StoredStreamPart[] = [];
      let terminalChunk: Extract<TextStreamPart<ToolSet>, { type: 'finish' }> | undefined;

      for await (const chunk of result.fullStream) {
        if (chunk.type === 'finish') terminalChunk = chunk;
        else yield chunk;

        if (chunk.type === 'start-step') sawTextInLastStep = false;
        if (chunk.type === 'text-delta' && chunk.text.trim().length > 0) sawTextInLastStep = true;
        if (chunk.type === 'tool-result' || chunk.type === 'tool-error') sawToolActivity = true;

        if (chunk.type === 'tool-call' || chunk.type === 'tool-result' || chunk.type === 'tool-error') {
          accumulatedSteps.push(this.toStoredStreamPart(chunk));
        }
        if (chunk.type === 'finish-step') {
          lastStepFinishReason = chunk.finishReason;
          const inputTokens = chunk.usage?.inputTokens ?? this.estimateInputTokens({ ...currentInput, messages: currentMessages });
          if (inputTokens >= compactionThreshold && accumulatedSteps.length > 0) {
            crossedThreshold = true;
          }
        }
      }

      const handedOff = accumulatedSteps.some((part) => isSuccessfulSendTaskHandoff(accumulatedSteps, part));
      const loopStopped = loopGuard.shouldStop();
      if (
        !crossedThreshold &&
        shouldRetryEmptyPostToolStop({
          terminalChunk,
          lastStepFinishReason,
          sawToolActivity,
          sawTextInLastStep,
          handedOff,
          loopStopped,
          emptyStopRetries,
        })
      ) {
        emptyStopRetries += 1;
        this.logger?.warn(`Empty stop after tool result detected; retrying continuation (${emptyStopRetries}/${MAX_EMPTY_POST_TOOL_STOP_RETRIES})`);
        const priorMessages = await extractPostToolContinuationMessages(result);
        const nextMessages = [...currentMessages, ...priorMessages, { role: 'user' as const, content: EMPTY_POST_TOOL_STOP_NUDGE }];
        const nextCandidate = {
          ...currentInput,
          messages: nextMessages,
          systemPrompt: currentSystemPrompt,
          recoverFromContextBudget: undefined,
        };
        currentMessages = this.isWithinPreflightBudget(nextCandidate) ? nextMessages : this.fitRecoveredInput(nextCandidate).messages;
        if (currentInput.initialToolChoiceOnly) {
          currentInput = { ...currentInput, initialToolChoiceOnly: false, toolChoice: 'auto', activeTools: Object.keys(currentInput.tools) };
        }
        continue;
      }

      const finishedNormally = terminalChunk?.finishReason === 'stop' && lastStepFinishReason !== 'tool-calls';
      if (!crossedThreshold || finishedNormally || handedOff || loopStopped || compactionIteration >= MAX_MID_GENERATION_COMPACTIONS) {
        if (terminalChunk) yield terminalChunk;
        return;
      }

      this.logger?.info(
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

      currentSystemPrompt = currentInput.systemPrompt;
      // Compaction starts another SDK stream, but the initial cognitive choice
      // has already been consumed by this generation. Caller constraints persist.
      if (currentInput.initialToolChoiceOnly) {
        currentInput = { ...currentInput, initialToolChoiceOnly: false, toolChoice: 'auto', activeTools: Object.keys(currentInput.tools) };
      }
      const fittedResume = await this.fitCompactedResumeMessages({
        baseInput: { ...currentInput, systemPrompt: currentSystemPrompt, recoverFromContextBudget: undefined },
        userPrompt,
        summary: compactionResult.summary,
        retainedSteps: compactionResult.retainedSteps,
      });
      currentMessages = fittedResume.messages;
      if (fittedResume.instructionBlocks) {
        currentInput = { ...currentInput, instructionBlocks: fittedResume.instructionBlocks };
      }
    }
  }

  private isWithinPreflightBudget(input: BuildStreamResultInput): boolean {
    try {
      this.assertWithinPreflightBudget(input);
      return true;
    } catch (error) {
      if (error instanceof AiContextBudgetExceededError) return false;
      throw error;
    }
  }

  private async tryCompactedResumeCandidate(
    baseInput: BuildStreamResultInput,
    userPrompt: string,
    summary: string,
    retainedSteps: StoredStreamPart[],
  ): Promise<ModelMessage[] | null> {
    const compacted = await this.buildCompactedMessages(summary, retainedSteps);
    const resumed = buildResumedCompactedMessages(userPrompt, compacted);
    return this.isWithinPreflightBudget({ ...baseInput, messages: resumed }) ? resumed : null;
  }

  private async fitCompactedResumeMessages(params: {
    baseInput: BuildStreamResultInput;
    userPrompt: string;
    summary: string;
    retainedSteps: StoredStreamPart[];
  }): Promise<{ messages: ModelMessage[]; instructionBlocks?: InstructionBlock[] }> {
    const { baseInput, userPrompt, summary, retainedSteps } = params;
    const direct = await this.tryCompactedResumeCandidate(baseInput, userPrompt, summary, retainedSteps);
    if (direct) return { messages: direct };

    let workingSteps = retainedSteps;
    for (const byteCap of [16 * 1024, 4 * 1024, 1024]) {
      if (workingSteps.length === 0) break;
      workingSteps = workingSteps.map((step) => pruneStreamChunk(step, byteCap));
      const pruned = await this.tryCompactedResumeCandidate(baseInput, userPrompt, summary, workingSteps);
      if (pruned) return { messages: pruned };
    }

    while (workingSteps.length > 0) {
      const dropCount = Math.max(1, Math.ceil(workingSteps.length / 2));
      workingSteps = workingSteps.slice(dropCount);
      const shrunk = await this.tryCompactedResumeCandidate(baseInput, userPrompt, summary, workingSteps);
      if (shrunk) return { messages: shrunk };
    }

    return this.fitSummaryOnlyResumeMessages(baseInput, userPrompt, summary);
  }

  private trimLargestInstructionBlock(blocks: InstructionBlock[] | undefined): InstructionBlock[] | null {
    if (!blocks?.length) return null;
    let maxIdx = -1;
    let maxLen = 1024;
    for (let i = 0; i < blocks.length; i += 1) {
      const len = blocks[i]?.content?.length ?? 0;
      if (len > maxLen) {
        maxLen = len;
        maxIdx = i;
      }
    }
    if (maxIdx < 0) return null;
    const targetBlock = blocks[maxIdx];
    const targetLen = Math.max(1024, Math.floor(targetBlock.content.length * 0.55));
    const headLen = Math.floor(targetLen * 0.45);
    const tailLen = targetLen - headLen;
    const trimmedContent = `${targetBlock.content.slice(0, headLen)}\n[… instruction context truncated to fit context window …]\n${targetBlock.content.slice(-tailLen)}`;
    return blocks.map((block, index) => (index === maxIdx ? { ...block, content: trimmedContent } : block));
  }

  private async fitSummaryOnlyResumeMessages(
    baseInput: BuildStreamResultInput,
    userPrompt: string,
    summary: string,
  ): Promise<{ messages: ModelMessage[]; instructionBlocks?: InstructionBlock[] }> {
    let candidateSummary = summary;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      if (candidateSummary.length <= 256) break;
      const target = Math.max(256, Math.floor(candidateSummary.length * 0.5));
      const headLength = Math.floor(target * 0.6);
      const tailLength = target - headLength;
      candidateSummary = `${candidateSummary.slice(0, headLength)}\n[… compaction summary truncated to fit context window …]\n${candidateSummary.slice(-tailLength)}`;
      const fitted = await this.tryCompactedResumeCandidate(baseInput, userPrompt, candidateSummary, []);
      if (fitted) return { messages: fitted };
    }

    let candidatePrompt = userPrompt;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      if (candidatePrompt.length <= 512) break;
      const target = Math.max(512, Math.floor(candidatePrompt.length * 0.5));
      const headLength = Math.floor(target * 0.6);
      const tailLength = target - headLength;
      candidatePrompt = `${candidatePrompt.slice(0, headLength)}\n[… prompt truncated during compaction to fit context window …]\n${candidatePrompt.slice(-tailLength)}`;
      const fitted = await this.tryCompactedResumeCandidate(baseInput, candidatePrompt, candidateSummary, []);
      if (fitted) return { messages: fitted };
    }

    const emptyPromptFit = await this.tryCompactedResumeCandidate(baseInput, '', candidateSummary, []);
    if (emptyPromptFit) return { messages: emptyPromptFit };

    let workingBlocks = baseInput.instructionBlocks;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const nextBlocks = this.trimLargestInstructionBlock(workingBlocks);
      if (!nextBlocks) break;
      workingBlocks = nextBlocks;
      const fitted = await this.tryCompactedResumeCandidate({ ...baseInput, instructionBlocks: workingBlocks }, candidatePrompt, candidateSummary, []);
      if (fitted) return { messages: fitted, instructionBlocks: workingBlocks };
      const fittedNoPrompt = await this.tryCompactedResumeCandidate({ ...baseInput, instructionBlocks: workingBlocks }, '', candidateSummary, []);
      if (fittedNoPrompt) return { messages: fittedNoPrompt, instructionBlocks: workingBlocks };
    }

    const compacted = await this.buildCompactedMessages(candidateSummary, []);
    return {
      messages: buildResumedCompactedMessages(candidatePrompt, compacted),
      ...(workingBlocks !== baseInput.instructionBlocks ? { instructionBlocks: workingBlocks } : {}),
    };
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
        const boundedOutput = pruneToolOutput(rawOutput, DEFAULT_MODEL_TOOL_OUTPUT_MAX_BYTES);
        const value = typeof boundedOutput === 'string' ? boundedOutput : JSON.stringify(boundedOutput ?? null);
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
    const normalizer = NORMALIZE_CHUNK_HANDLERS[chunk.type];
    return normalizer ? normalizer(chunk, this) : { type: 'stream-event', eventType: chunk.type };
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
    const loopTelemetry =
      state.loopGuardDiagnostics &&
      (state.loopGuardDiagnostics.level1Warnings > 0 || state.loopGuardDiagnostics.level2ShortCircuits > 0 || state.loopGuardDiagnostics.stopped)
        ? state.loopGuardDiagnostics
        : undefined;
    return {
      text: state.accumulatedText,
      streamParts: state.streamParts,
      usage: state.usage,
      finishReason: state.finishReason,
      providerMetadata:
        state.generationMetrics || loopTelemetry
          ? {
              ...state.providerMetadata,
              ...(state.generationMetrics ? { lilkaGenerationMetrics: state.generationMetrics.result() } : {}),
              ...(loopTelemetry ? { lilkaLoopGuardDiagnostics: loopTelemetry } : {}),
            }
          : state.providerMetadata,
    };
  }

  toStoredStreamPart(chunk: TextStreamPart<ToolSet>): StoredStreamPart {
    const occurredAt = new Date().toISOString();
    const record = asTypedRecord(chunk);
    if (!record) return { type: 'unknown', value: chunk, occurredAt };
    const formatter = STORED_STREAM_PART_HANDLERS[record.type];
    return formatter ? formatter(record, occurredAt, this) : ({ ...record, occurredAt } as unknown as StoredStreamPart);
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

type TypedChunkRecord = Record<string, unknown> & { type: string };

function asTypedRecord(value: unknown): TypedChunkRecord | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.type === 'string' ? (candidate as TypedChunkRecord) : null;
}

const NORMALIZE_CHUNK_HANDLERS: Record<string, (chunk: TextStreamPart<ToolSet>, mapper: AiStreamMapper) => MessageStreamChunk> = {
  'text-delta': (chunk) => ({ type: 'text-delta', text: (chunk as Extract<TextStreamPart<ToolSet>, { type: 'text-delta' }>).text }),
  'reasoning-delta': (chunk) => ({ type: 'reasoning-delta', text: (chunk as Extract<TextStreamPart<ToolSet>, { type: 'reasoning-delta' }>).text }),
  'tool-call': (chunk) => {
    const part = chunk as Extract<TextStreamPart<ToolSet>, { type: 'tool-call' }>;
    return pruneStreamChunk({ type: 'tool-call', toolCallId: part.toolCallId, toolName: part.toolName, input: part.input });
  },
  'tool-result': (chunk) => {
    const part = chunk as Extract<TextStreamPart<ToolSet>, { type: 'tool-result' }>;
    return pruneStreamChunk(
      {
        type: 'tool-result',
        toolCallId: part.toolCallId,
        toolName: part.toolName,
        output: part.output,
        ...(part.preliminary ? { preliminary: true } : {}),
      },
      DEFAULT_MODEL_TOOL_OUTPUT_MAX_BYTES,
    );
  },
  'tool-error': (chunk) => {
    const part = chunk as Extract<TextStreamPart<ToolSet>, { type: 'tool-error' }>;
    return pruneStreamChunk({ type: 'tool-error', toolCallId: part.toolCallId, toolName: part.toolName, error: part.error });
  },
  finish: (chunk, mapper) => {
    const part = chunk as Extract<TextStreamPart<ToolSet>, { type: 'finish' }>;
    return {
      type: 'finish',
      finishReason: part.finishReason,
      totalUsage: mapper.toDomainUsage(part.totalUsage),
      providerMetadata: mapper.toDomainProviderMetadata((part as { providerMetadata?: ProviderMetadata }).providerMetadata),
    };
  },
  'finish-step': (chunk, mapper) => {
    const part = chunk as Extract<TextStreamPart<ToolSet>, { type: 'finish-step' }>;
    return {
      type: 'finish-step',
      finishReason: part.finishReason,
      usage: mapper.toDomainUsage(part.usage),
      providerMetadata: mapper.toDomainProviderMetadata(part.providerMetadata),
    };
  },
  error: (chunk) => ({ type: 'error', error: (chunk as Extract<TextStreamPart<ToolSet>, { type: 'error' }>).error }),
};

// Never retain provider HTTP request/response envelopes (`start-step.request`,
// `finish-step.response`, `raw.rawValue`) inside the stream working set;
// cumulative request bodies grow monotonically per step and can exceed
// bounded encoding/retention budgets.
const STORED_STREAM_PART_HANDLERS: Record<string, (record: TypedChunkRecord, occurredAt: string, mapper: AiStreamMapper) => StoredStreamPart> = {
  'start-step': (_record, occurredAt) => ({ type: 'start-step', occurredAt }),
  'finish-step': (record, occurredAt, mapper) => ({
    type: 'finish-step',
    finishReason: record.finishReason,
    usage: mapper.toDomainUsage(record.usage as LanguageModelUsage | undefined),
    ...(record.providerMetadata !== undefined ? { providerMetadata: mapper.toDomainProviderMetadata(record.providerMetadata as ProviderMetadata) } : {}),
    occurredAt,
  }),
  raw: (_record, occurredAt) => ({ type: 'raw', occurredAt }),
  finish: (record, occurredAt) => {
    const { response: _response, ...rest } = record;
    return { ...rest, occurredAt } as unknown as StoredStreamPart;
  },
  'tool-call': (record, occurredAt) =>
    pruneStreamChunk({
      type: 'tool-call',
      toolCallId: record.toolCallId,
      toolName: record.toolName,
      input: record.input,
      occurredAt,
    }) as unknown as StoredStreamPart,
  'tool-result': (record, occurredAt) =>
    pruneStreamChunk({
      type: 'tool-result',
      toolCallId: record.toolCallId,
      toolName: record.toolName,
      output: record.output,
      ...(record.preliminary ? { preliminary: true } : {}),
      occurredAt,
    }) as unknown as StoredStreamPart,
  'tool-error': (record, occurredAt) =>
    pruneStreamChunk({
      type: 'tool-error',
      toolCallId: record.toolCallId,
      toolName: record.toolName,
      error: record.error,
      occurredAt,
    }) as unknown as StoredStreamPart,
};

type ToolGuardRuntimeContext = {
  loopGuard: ToolLoopGuard;
  getResourceFailure: () => Error | undefined;
  setResourceFailure: (fatal: Error) => void;
  reportDiagnostics: () => void;
};

function isPreliminaryToolStreamEvent(part: unknown): boolean {
  if (!part || typeof part !== 'object' || Array.isArray(part)) return false;
  const record = part as Record<string, unknown>;
  return 'codeModeEvent' in record || 'subagentEvent' in record || (record.entity === 'line_run' && record.action === 'progress');
}

const SCALAR_MODEL_OUTPUT_ENVELOPE_TYPES = new Set<unknown>(['text', 'error-text', 'json', 'error-json']);

function asPlainObjectRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function boundToolResultPartForModel(part: unknown): unknown {
  const record = asPlainObjectRecord(part);
  if (!record || record.type !== 'tool-result') return part;
  const outputRecord = asPlainObjectRecord(record.output);
  if (!outputRecord || !('value' in outputRecord)) return part;
  const boundedValue = pruneToolOutput(outputRecord.value, DEFAULT_MODEL_TOOL_OUTPUT_MAX_BYTES);
  if (boundedValue === outputRecord.value) return part;
  return { ...record, output: { ...outputRecord, value: boundedValue } };
}

function boundOutboundModelMessages(messages: ModelMessage[]): ModelMessage[] {
  let changed = false;
  const next = messages.map((message) => {
    if (message.role !== 'tool' || !Array.isArray(message.content)) return message;
    let partsChanged = false;
    const boundedParts = message.content.map((part) => {
      const bounded = boundToolResultPartForModel(part);
      if (bounded !== part) partsChanged = true;
      return bounded;
    });
    if (!partsChanged) return message;
    changed = true;
    return { ...message, content: boundedParts } as ModelMessage;
  });
  return changed ? next : messages;
}

function capModelContentEntry(entry: unknown): unknown {
  const item = asPlainObjectRecord(entry);
  if (!item || item.type !== 'text' || typeof item.text !== 'string') return entry;
  const boundedText = pruneToolOutput(item.text, DEFAULT_MODEL_TOOL_OUTPUT_MAX_BYTES);
  return boundedText === item.text ? entry : { ...item, text: boundedText };
}

function capModelOutputEnvelope(envelope: unknown): unknown {
  const record = asPlainObjectRecord(envelope);
  if (!record) return envelope;
  if (SCALAR_MODEL_OUTPUT_ENVELOPE_TYPES.has(record.type) && 'value' in record) {
    const bounded = pruneToolOutput(record.value, DEFAULT_MODEL_TOOL_OUTPUT_MAX_BYTES);
    return bounded === record.value ? envelope : { ...record, value: bounded };
  }
  if (record.type === 'content' && Array.isArray(record.value)) {
    return { ...record, value: record.value.map(capModelContentEntry) };
  }
  return envelope;
}

function wrapToolModelOutput(tool: ToolSet[string]): ToolSet[string]['toModelOutput'] {
  const existing = tool.toModelOutput;
  if (existing) {
    return ((options: Parameters<NonNullable<ToolSet[string]['toModelOutput']>>[0]) =>
      capModelOutputEnvelope(existing(options))) as ToolSet[string]['toModelOutput'];
  }
  return (({ output }: { output: unknown }) => {
    const bounded = pruneToolOutput(output, DEFAULT_MODEL_TOOL_OUTPUT_MAX_BYTES);
    if (typeof bounded === 'string') return { type: 'text' as const, value: bounded };
    return { type: 'json' as const, value: (bounded ?? null) as never };
  }) as ToolSet[string]['toModelOutput'];
}

function checkFatalToolResult(result: unknown, ctx: ToolGuardRuntimeContext): unknown {
  const fatal = result && typeof result === 'object' && 'error' in result ? findLocalResourceError(result.error) : undefined;
  if (fatal) {
    ctx.setResourceFailure(fatal);
    throw fatal;
  }
  return result;
}

function handleToolExecutionFailure(name: string, toolInput: unknown, error: unknown, ctx: ToolGuardRuntimeContext): unknown {
  const fatal = findLocalResourceError(error);
  if (fatal) {
    ctx.setResourceFailure(fatal);
    return fatal;
  }
  const decision = ctx.loopGuard.afterError(name, toolInput, error);
  if (decision.warned || decision.shouldStop) ctx.reportDiagnostics();
  if (!decision.warned || !decision.warning) return error;
  const baseMessage = error instanceof Error ? error.message : String(error);
  return new Error(`${baseMessage}\n\n[loopGuardWarning]: ${decision.warning}`, { cause: error });
}

function finalizeToolOutput(name: string, toolInput: unknown, output: unknown, ctx: ToolGuardRuntimeContext): unknown {
  checkFatalToolResult(output, ctx);
  const after = ctx.loopGuard.afterExecute(name, toolInput, output);
  if (after.warned || after.shouldStop) ctx.reportDiagnostics();
  return after.output;
}

function assertNoResourceFailure(ctx: ToolGuardRuntimeContext): void {
  const resourceFailure = ctx.getResourceFailure();
  if (resourceFailure) throw resourceFailure;
}

async function closeAsyncIterator(iterator: AsyncIterator<unknown>, completed: boolean): Promise<void> {
  if (!completed && typeof iterator.return === 'function') {
    await iterator.return();
  }
}

async function* wrapStreamingToolOutput(
  name: string,
  toolInput: unknown,
  iterable: AsyncIterable<unknown>,
  ctx: ToolGuardRuntimeContext,
): AsyncGenerator<unknown> {
  let hasPending = false;
  let pending: unknown;
  const iterator = iterable[Symbol.asyncIterator]();
  let completed = false;
  try {
    for (let step = await iterator.next(); !step.done; step = await iterator.next()) {
      assertNoResourceFailure(ctx);
      if (isPreliminaryToolStreamEvent(step.value)) {
        yield checkFatalToolResult(step.value, ctx);
        continue;
      }
      if (hasPending) yield checkFatalToolResult(pending, ctx);
      pending = step.value;
      hasPending = true;
    }
    completed = true;
    if (hasPending) {
      yield finalizeToolOutput(name, toolInput, pending, ctx);
    }
  } catch (error) {
    throw handleToolExecutionFailure(name, toolInput, error, ctx);
  } finally {
    await closeAsyncIterator(iterator, completed);
  }
}

function wrapSingleToolWithGuards(name: string, tool: ToolSet[string], ctx: ToolGuardRuntimeContext): ToolSet[string] {
  const execute = tool.execute;
  if (!execute) return tool;
  return {
    ...tool,
    toModelOutput: wrapToolModelOutput(tool),
    execute: ((toolInput: unknown, toolOptions: unknown) => {
      const resourceFailure = ctx.getResourceFailure();
      if (resourceFailure) throw resourceFailure;
      const before = ctx.loopGuard.beforeExecute(name, toolInput);
      if (before.action === 'short-circuit') {
        ctx.reportDiagnostics();
        return before.output;
      }
      let result: unknown;
      try {
        result = execute.call(tool, toolInput as never, toolOptions as never);
      } catch (error) {
        throw handleToolExecutionFailure(name, toolInput, error, ctx);
      }
      if (result && typeof result === 'object' && Symbol.asyncIterator in result) {
        return wrapStreamingToolOutput(name, toolInput, result as AsyncIterable<unknown>, ctx);
      }
      return Promise.resolve(result).then(
        (resolved) => finalizeToolOutput(name, toolInput, resolved, ctx),
        (error) => {
          throw handleToolExecutionFailure(name, toolInput, error, ctx);
        },
      );
    }) as typeof execute,
  };
}

function wrapToolsWithGuards(tools: ToolSet, ctx: ToolGuardRuntimeContext): ToolSet {
  const guarded: ToolSet = { ...tools };
  for (const [name, tool] of Object.entries(tools)) {
    guarded[name] = wrapSingleToolWithGuards(name, tool, ctx);
  }
  return guarded;
}

function createStepRequestCapturer(onStepRequestCaptured: BuildStreamResultInput['onStepRequestCaptured']) {
  if (!onStepRequestCaptured) return undefined;
  let stepCounter = 0;
  return async (stepResult: { request?: { body?: unknown } }) => {
    const rawBody = stepResult?.request?.body;
    if (rawBody === undefined || rawBody === null) return;
    const stepIndex = stepCounter;
    stepCounter += 1;
    let parsedBody: unknown = rawBody;
    if (typeof rawBody === 'string') {
      try {
        parsedBody = JSON.parse(rawBody);
      } catch {
        parsedBody = rawBody;
      }
    }
    try {
      await onStepRequestCaptured({
        stepIndex,
        requestBody: parsedBody,
        capturedAt: new Date().toISOString(),
      });
    } catch {
      // Exact transport telemetry must never interrupt model streaming.
    }
  };
}

function hasSendTaskTool(tools: ToolSet): boolean {
  return Boolean(tools.send_task || tools.execute_tools);
}

function isSuccessfulSendTaskHandoff(parts: StoredStreamPart[], part: StoredStreamPart): boolean {
  if (part.type !== 'tool-call' || typeof part.toolName !== 'string') return false;
  const verb = subagentVerbOf({ toolName: part.toolName, input: part.input }).trim();
  if (verb !== 'send_task') return false;
  return hasSuccessfulCorrelatedToolResult(parts, part, part.toolName);
}

function isSuccessfulTaskHandoffOutput(output: unknown): boolean {
  if (typeof output === 'string') {
    try {
      return isSuccessfulTaskHandoffOutput(JSON.parse(output));
    } catch {
      return false;
    }
  }
  return Boolean(output && typeof output === 'object' && (output as { success?: unknown }).success === true);
}

function hasSuccessfulSendTaskStepHandoff(payload: {
  steps: Array<{
    toolCalls?: Array<{ toolName: string; toolCallId: string; input?: unknown }>;
    toolResults?: Array<{ toolName: string; toolCallId: string; output: unknown }>;
  }>;
}): boolean {
  if (hasSuccessfulTaskHandoff(payload)) return true;
  const last = payload.steps.at(-1);
  return Boolean(
    last?.toolCalls?.some(
      (call) =>
        subagentVerbOf(call).trim() === 'send_task' &&
        last.toolResults?.some(
          (result) => result.toolCallId === call.toolCallId && result.toolName === call.toolName && isSuccessfulTaskHandoffOutput(result.output),
        ),
    ),
  );
}

function hasAcceptedSubmitResult({
  steps,
}: {
  steps: Array<{
    toolCalls?: Array<{ toolName: string; toolCallId: string }>;
    toolResults?: Array<{ toolName: string; toolCallId: string; output: unknown }>;
  }>;
}): boolean {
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
}

function toAssistantParts(content: ModelMessage['content']): Array<Record<string, unknown>> {
  if (typeof content === 'string') return content ? [{ type: 'text', text: content }] : [];
  if (Array.isArray(content)) return content.map((part) => ({ ...(part as Record<string, unknown>) }));
  return [];
}

function mergeAdjacentAssistantInCompacted(messages: ModelMessage[]): ModelMessage[] {
  const merged: ModelMessage[] = [];
  for (const message of messages) {
    const previous = merged.at(-1);
    if (message.role === 'assistant' && previous?.role === 'assistant') {
      const combined = [...toAssistantParts(previous.content), ...toAssistantParts(message.content)];
      merged[merged.length - 1] = {
        ...previous,
        content: combined.length > 0 ? (combined as ModelMessage['content']) : '',
      } as ModelMessage;
      continue;
    }
    merged.push(message);
  }
  return merged;
}

function buildResumedCompactedMessages(userPrompt: string, compactedMessages: ModelMessage[]): ModelMessage[] {
  const nonEmptyCompacted = compactedMessages.filter((message) => {
    if (typeof message.content === 'string') return message.content.trim().length > 0;
    return Array.isArray(message.content) && message.content.length > 0;
  });
  const merged = mergeAdjacentAssistantInCompacted(nonEmptyCompacted);
  const messages: ModelMessage[] = [];
  if (userPrompt.trim()) {
    messages.push({ role: 'user', content: userPrompt });
  }
  messages.push(...merged);
  if (messages.at(-1)?.role === 'assistant') {
    messages.push({ role: 'user', content: 'Continue working on the request using the compacted progress above.' });
  }
  return messages.length > 0 ? messages : [{ role: 'user', content: userPrompt || 'Continue.' }];
}
