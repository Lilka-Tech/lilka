import { createHash } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import type { LanguageModel } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { ContextCheckpointService } from '@/server/lilka/messages/journal/application/services/context-checkpoint.service';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { traceSourceReference } from '@/server/lilka/messages/journal/domain/services/trace-source-reference';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { assertGenerationAllowed } from '@/server/shared/modules/ai/generation-execution-policy';
import { CODEX_COMPACTION_PROMPT } from '@/server/shared/prompts/codex-compaction.prompt';
import type { StoredStreamPart } from '@/server/shared/types/message-generation.type';
import { decodeCompressionHookResult, decodeCompressionHookSelection } from './compression-hook-selection';
import { HookContentStore } from './hook-content-store';

const RETAINED_STEPS_CONTEXT_RATIO = 0.2;
const SUMMARY_MAX_TOKENS_RATIO = 0.25;
const SUMMARY_MAX_TOKENS_CAP = 2048;
const TOOL_INPUT_MAX_CHARS = 4000;
const TOOL_OUTPUT_MAX_CHARS = 4000;
const CONSERVATIVE_CHARS_PER_TOKEN = 2.4;

export type MidGenerationCompactionInput = {
  model: LanguageModel;
  userPrompt: string;
  steps: StoredStreamPart[];
  contextWindow: number;
  taskId?: string;
  conversationId?: string;
  agentId?: string;
  projectId?: string | null;
  stepId?: string | null;
  modelMetadata?: Record<string, unknown> | null;
  compactionIteration?: number;
};

export type MidGenerationCompactionResult = {
  summary: string;
  retainedSteps: StoredStreamPart[];
  checkpointId?: string;
  checkpointVersion?: number;
  modelCallId?: string;
  fallbackUsed: boolean;
};

@Injectable()
export class MidGenerationCompactionService {
  constructor(
    @InjectPinoLogger(MidGenerationCompactionService.name)
    private readonly logger: PinoLogger,
    private readonly checkpoints: ContextCheckpointService,
    private readonly executionTraces: ExecutionTraceService,
    @Optional() private readonly executionJournal?: ExecutionJournalService,
    @Optional() private readonly hookSink?: ScopedLifecycleSink,
    @Optional() private readonly hookContent?: HookContentStore,
  ) {}

  compact(input: MidGenerationCompactionInput): Promise<MidGenerationCompactionResult> {
    const event = input.projectId && this.hookSink && this.hookContent ? this.buildCompressionHookEvent(input, input.projectId) : null;
    return event ? this.compactWithHook(input, event) : this.compactCore(input);
  }

  private buildCompressionHookEvent(input: MidGenerationCompactionInput, projectId: string): Parameters<ScopedLifecycleSink['execute']>[0] {
    const key = `mid-compression:${input.taskId ?? 'task'}:${input.compactionIteration ?? 1}`;
    return {
      boundary: 'context' as const,
      phase: 'before' as const,
      operationId: key,
      runId: key,
      planRevision: 0,
      projectId,
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
      ...(input.agentId ? { agentId: input.agentId } : {}),
      ...(input.taskId ? { taskId: input.taskId } : {}),
      operationKind: 'compression',
    };
  }

  private async compactWithHook(
    input: MidGenerationCompactionInput,
    event: Parameters<ScopedLifecycleSink['execute']>[0],
  ): Promise<MidGenerationCompactionResult> {
    let state: Record<string, unknown> = {};
    try {
      const selection = await this.selectCompressionHook(input, event);
      state = selection.state;
      const result =
        selection.defaultPromptSelected || selection.selectedSummary
          ? await this.compactCore(input, selection.selectedPrompt, selection.selectedSummary)
          : this.skippedCompression(input);
      await this.hookSink!.execute({ ...event, phase: 'after' }, { context: state.context });
      return result;
    } catch (error) {
      await this.hookSink!.execute({ ...event, phase: 'error' }, { context: state.context });
      throw error;
    } finally {
      await this.hookSink!.execute({ ...event, boundary: 'run', phase: 'after' }, {});
    }
  }

  private skippedCompression(input: MidGenerationCompactionInput): MidGenerationCompactionResult {
    const retainedCount = Math.max(1, this.computeRetainedStepCount(input.steps, input.contextWindow));
    return { summary: '', retainedSteps: input.steps.slice(-retainedCount), fallbackUsed: true };
  }

  private async selectCompressionHook(input: MidGenerationCompactionInput, event: Parameters<ScopedLifecycleSink['execute']>[0]) {
    await this.hookSink!.execute({ ...event, boundary: 'run', trigger: 'manual' }, {});
    const retainedCount = this.computeRetainedStepCount(input.steps, input.contextWindow);
    const sourceText = this.formatStepsForSummary(input.steps.slice(0, input.steps.length - retainedCount));
    const state = await this.hookSink!.execute(event, {
      context: { tokenCount: input.steps.reduce((total, step) => total + this.estimateStepTokens(step), 0), sourceText },
    });
    const reference = (state.context as { messages?: unknown } | undefined)?.messages;
    const output = typeof reference === 'string' ? this.hookContent!.take(reference) : null;
    const selected = output ? decodeCompressionHookSelection(output) : null;
    return {
      state,
      selectedPrompt: selected?.systemPrompt,
      selectedSummary: output ? (decodeCompressionHookResult(output) ?? undefined) : undefined,
      defaultPromptSelected: selected !== null,
    };
  }

  private async compactCore(input: MidGenerationCompactionInput, selectedPrompt?: string, selectedSummary?: string): Promise<MidGenerationCompactionResult> {
    if (!selectedSummary) assertGenerationAllowed('generative_mid_compaction');
    const { steps, contextWindow, taskId } = input;
    if (!taskId) throw new Error('MID_GENERATION_CHECKPOINT_OWNER_REQUIRED');
    input.modelMetadata = {
      ...(input.modelMetadata ?? {}),
      compressionPromptVersion: 'mid-generation-compaction/v1',
      compressionPromptVariant: 'toolCalls',
    };

    this.logger.info(`Mid-generation compaction started: ${JSON.stringify({ steps: steps.length, contextWindow })}`);

    const retainedCount = this.computeRetainedStepCount(steps, contextWindow);
    const stepsToCompact = steps.slice(0, steps.length - retainedCount);
    const retainedSteps = steps.slice(steps.length - retainedCount);

    const stepsText = this.formatStepsForSummary(stepsToCompact);
    const userPrompt = [
      selectedPrompt ?? CODEX_COMPACTION_PROMPT,
      '',
      '## Your goal (for context)',
      input.userPrompt,
      '',
      '## Tool call history to summarize',
      stepsText,
    ].join('\n');

    const { journalCall, requestSnapshot, summary, fallbackUsed, summaryFailure } = await this.resolveCompactionSummary({
      input,
      taskId,
      stepsToCompact,
      retainedSteps,
      userPrompt,
      selectedSummary,
    });

    if (summaryFailure) {
      await this.persistFailedCheckpoint(input, stepsToCompact, retainedSteps, summaryFailure, journalCall?.id, requestSnapshot?.id);
    }
    const checkpoint = await this.persistCheckpoint({
      input,
      stepsToCompact,
      retainedSteps,
      summary,
      fallbackUsed,
      modelCallId: fallbackUsed ? undefined : journalCall?.id,
      contextSnapshotId: requestSnapshot?.id,
    });
    return {
      summary,
      retainedSteps,
      checkpointId: checkpoint.id,
      checkpointVersion: checkpoint.version,
      modelCallId: fallbackUsed ? undefined : journalCall?.id,
      fallbackUsed,
    };
  }

  private async resolveCompactionSummary(params: {
    input: MidGenerationCompactionInput;
    taskId: string;
    stepsToCompact: StoredStreamPart[];
    retainedSteps: StoredStreamPart[];
    userPrompt: string;
    selectedSummary?: string;
  }) {
    if (params.selectedSummary) {
      return { journalCall: null, requestSnapshot: null, summary: params.selectedSummary, fallbackUsed: false, summaryFailure: null };
    }
    const { input, taskId, stepsToCompact, retainedSteps, userPrompt } = params;
    const { journalCall, requestSnapshot } = await this.startCompactionCall(input, taskId, stepsToCompact, retainedSteps, userPrompt);
    const result = await this.generateCompactionSummary(input, userPrompt, stepsToCompact, retainedSteps, journalCall);
    return { journalCall, requestSnapshot, ...result };
  }

  private async startCompactionCall(
    input: MidGenerationCompactionInput,
    taskId: string,
    stepsToCompact: StoredStreamPart[],
    retainedSteps: StoredStreamPart[],
    userPrompt: string,
  ) {
    const trace = await this.executionTraces.ensureTaskTrace(taskId);
    const sourceReferences = stepsToCompact.map((step, index) => this.stepReference(step, index));
    const retainedSourceReferences = retainedSteps.map((step, index) => this.stepReference(step, stepsToCompact.length + index));
    const journalCall =
      trace && this.executionJournal
        ? await this.executionJournal.startModelCall({
            executionId: trace.id,
            idempotencyKey: `compaction:${this.idempotencyKey(taskId, input.stepId, input.compactionIteration, sourceReferences, retainedSourceReferences)}`,
            phase: 'compaction',
            backendAttempt: input.compactionIteration ?? 1,
            providerKind: typeof input.modelMetadata?.provider === 'string' ? input.modelMetadata.provider : null,
            modelId: typeof input.modelMetadata?.modelId === 'string' ? input.modelMetadata.modelId : null,
          })
        : null;
    const requestSnapshot = journalCall
      ? await this.executionTraces.captureTaskContext(taskId, {
          stepId: input.stepId,
          modelCallId: journalCall.id,
          context: { kind: 'context-compaction-request', scope: 'mid-generation', messages: [{ role: 'user', content: userPrompt }] },
        })
      : null;
    if (journalCall) await this.executionJournal?.markModelCallSent(journalCall.id);
    return { journalCall, requestSnapshot };
  }

  private async generateCompactionSummary(
    input: MidGenerationCompactionInput,
    userPrompt: string,
    stepsToCompact: StoredStreamPart[],
    retainedSteps: StoredStreamPart[],
    journalCall: Awaited<ReturnType<ExecutionJournalService['startModelCall']>> | null,
  ) {
    let summary: string;
    let fallbackUsed = false;
    let summaryFailure: unknown;
    try {
      const { generateText } = await loadAiRuntime();
      const summaryMaxTokens = Math.min(SUMMARY_MAX_TOKENS_CAP, Math.floor(input.contextWindow * SUMMARY_MAX_TOKENS_RATIO));
      const result = await generateText({
        model: input.model,
        messages: [{ role: 'user', content: userPrompt }],
        maxOutputTokens: summaryMaxTokens,
        temperature: 0.2,
      });

      summary = result.text.trim();
      if (!summary) {
        fallbackUsed = true;
        summaryFailure = new Error('Compaction model returned an empty summary');
        summary = this.fallbackSummary(stepsToCompact);
        if (journalCall) await this.executionJournal?.closeModelCall(journalCall.id, 'failed', { error: 'Compaction model returned an empty summary' });
      }

      if (!fallbackUsed && journalCall) {
        await this.executionJournal?.closeModelCall(journalCall.id, 'completed', { summary, usage: result.usage });
      }

      this.logger.info(
        `Mid-generation compaction completed: ${JSON.stringify({
          compactedSteps: stepsToCompact.length,
          retainedSteps: retainedSteps.length,
          summaryLength: summary.length,
        })}`,
      );
    } catch (error) {
      this.logger.error(`Mid-generation compaction failed, using fallback: ${error}`);
      fallbackUsed = true;
      summaryFailure = error;
      summary = this.fallbackSummary(stepsToCompact);
      if (journalCall) await this.executionJournal?.closeModelCall(journalCall.id, 'failed', { error: error instanceof Error ? error.message : String(error) });
    }
    return { summary, fallbackUsed, summaryFailure };
  }

  private async persistFailedCheckpoint(
    input: MidGenerationCompactionInput,
    stepsToCompact: StoredStreamPart[],
    retainedSteps: StoredStreamPart[],
    failure: unknown,
    modelCallId?: string,
    contextSnapshotId?: string,
  ): Promise<void> {
    if (!input.taskId) throw new Error('MID_GENERATION_CHECKPOINT_OWNER_REQUIRED');
    const trace = await this.executionTraces.ensureTaskTrace(input.taskId);
    const sourceReferences = stepsToCompact.map((step, index) => this.stepReference(step, index));
    const retainedSourceReferences = retainedSteps.map((step, index) => this.stepReference(step, stepsToCompact.length + index));
    const checkpoint = await this.checkpoints.append({
      ownerType: 'execution',
      ownerId: trace?.id ?? input.taskId,
      idempotencyKey: `${this.idempotencyKey(input.taskId, input.stepId, input.compactionIteration, sourceReferences, retainedSourceReferences)}:failed`,
      reason: 'mid-generation-summary-failed',
      status: 'failed',
      sourceReferences,
      retainedSourceReferences,
      tokensBefore: [...stepsToCompact, ...retainedSteps].reduce((total, step) => total + this.estimateStepTokens(step), 0),
      retainedTokens: retainedSteps.reduce((total, step) => total + this.estimateStepTokens(step), 0),
      modelMetadata: input.modelMetadata,
      policyVersion: 'mid-generation-compaction/v1',
      traceId: trace?.id ?? null,
      modelCallId,
      contextSnapshotId,
      sources: [
        ...sourceReferences.map((sourcePartId) => ({ disposition: 'compacted' as const, sourcePartId })),
        ...retainedSourceReferences.map((sourcePartId) => ({ disposition: 'retained' as const, sourcePartId })),
      ],
      failure,
    });
    await this.executionTraces.appendTaskEvent(input.taskId, {
      type: 'context.compaction_failed',
      source: 'context',
      payload: { checkpointId: checkpoint.id, checkpointVersion: checkpoint.version, stepId: input.stepId ?? null, failure },
    });
  }

  private async persistCheckpoint(params: {
    input: MidGenerationCompactionInput;
    stepsToCompact: StoredStreamPart[];
    retainedSteps: StoredStreamPart[];
    summary: string;
    fallbackUsed: boolean;
    modelCallId?: string;
    contextSnapshotId?: string;
  }) {
    const { input, stepsToCompact, retainedSteps, summary, fallbackUsed } = params;
    if (!input.taskId) throw new Error('MID_GENERATION_CHECKPOINT_OWNER_REQUIRED');
    const trace = await this.executionTraces.ensureTaskTrace(input.taskId);
    const sourceReferences = stepsToCompact.map((step, index) => this.stepReference(step, index));
    const retainedSourceReferences = retainedSteps.map((step, index) => this.stepReference(step, stepsToCompact.length + index));
    const tokensBefore = [...stepsToCompact, ...retainedSteps].reduce((total, step) => total + this.estimateStepTokens(step), 0);
    const retainedTokens = retainedSteps.reduce((total, step) => total + this.estimateStepTokens(step), 0);
    const summaryTokens = Math.ceil(summary.length / 4);
    const idempotencyKey = this.idempotencyKey(input.taskId, input.stepId, input.compactionIteration, sourceReferences, retainedSourceReferences);
    const checkpoint = await this.checkpoints.append({
      ownerType: 'execution',
      ownerId: trace?.id ?? input.taskId,
      idempotencyKey,
      reason: fallbackUsed ? 'mid-generation-context-window-fallback' : 'mid-generation-context-window',
      sourceReferences,
      summary,
      retainedSourceReferences,
      tokensBefore,
      summaryTokens,
      retainedTokens,
      tokensAfter: summaryTokens + retainedTokens,
      modelMetadata: input.modelMetadata,
      policyVersion: 'mid-generation-compaction/v1',
      traceId: trace?.id ?? null,
      modelCallId: params.modelCallId,
      contextSnapshotId: params.contextSnapshotId,
      sources: [
        ...sourceReferences.map((sourcePartId) => ({ disposition: 'compacted' as const, sourcePartId })),
        ...retainedSourceReferences.map((sourcePartId) => ({ disposition: 'retained' as const, sourcePartId })),
      ],
    });

    await this.executionTraces.appendTaskEvent(input.taskId, {
      type: 'context.compacted',
      source: 'context',
      payload: {
        checkpointId: checkpoint.id,
        checkpointVersion: checkpoint.version,
        stepId: input.stepId ?? null,
        fallbackUsed,
        sourceReferences,
        retainedSourceReferences,
        tokensBefore,
        summaryTokens,
        retainedTokens,
        tokensAfter: summaryTokens + retainedTokens,
      },
    });
    await this.executionTraces.captureTaskContext(input.taskId, {
      stepId: input.stepId ?? null,
      context: {
        kind: 'mid-generation-resume',
        activeCheckpointId: checkpoint.id,
        checkpointVersion: checkpoint.version,
        summary,
        retainedSteps,
        modelMetadata: input.modelMetadata ?? null,
      },
    });
    return checkpoint;
  }

  private stepReference(step: StoredStreamPart, index: number): string {
    return traceSourceReference(step, index);
  }

  private idempotencyKey(
    taskId: string,
    stepId: string | null | undefined,
    compactionIteration: number | undefined,
    sourceReferences: string[],
    retainedSourceReferences: string[],
  ): string {
    return createHash('sha256')
      .update(JSON.stringify({ taskId, stepId: stepId ?? null, compactionIteration: compactionIteration ?? 0, sourceReferences, retainedSourceReferences }))
      .digest('hex');
  }

  private computeRetainedStepCount(steps: StoredStreamPart[], contextWindow: number): number {
    if (steps.length === 0) return 0;
    const retainedBudget = Math.floor(contextWindow * RETAINED_STEPS_CONTEXT_RATIO);
    let tokensUsed = 0;
    let count = 0;

    for (let i = steps.length - 1; i >= 0; i--) {
      const stepTokens = this.estimateStepTokens(steps[i]);
      if (tokensUsed + stepTokens > retainedBudget) break;
      tokensUsed += stepTokens;
      count++;
    }

    return Math.max(count, 1);
  }

  private estimateStepTokens(step: StoredStreamPart): number {
    let serializedLength: number;
    try {
      serializedLength = JSON.stringify(step).length;
    } catch {
      serializedLength = this.stepToText(step).length;
    }
    return Math.ceil(serializedLength / CONSERVATIVE_CHARS_PER_TOKEN);
  }

  private formatStepsForSummary(steps: StoredStreamPart[]): string {
    return steps.map((step, index) => `[Step ${index + 1}] ${this.stepToText(step)}`).join('\n\n');
  }

  private stepToText(step: StoredStreamPart): string {
    if (step.type === 'tool-call') {
      const toolName = (step as { toolName?: string }).toolName ?? 'unknown';
      const input = (step as { input?: unknown }).input;
      const inputStr = JSON.stringify(input);
      const truncatedInput = inputStr.length > TOOL_INPUT_MAX_CHARS ? `${inputStr.slice(0, TOOL_INPUT_MAX_CHARS)}\n[...truncated]` : inputStr;
      return `Tool call: ${toolName}\nInput: ${truncatedInput}`;
    }
    if (step.type === 'tool-result') {
      const toolName = (step as { toolName?: string }).toolName ?? 'unknown';
      const output = (step as { output?: unknown }).output;
      const outputStr = typeof output === 'string' ? output : JSON.stringify(output);
      const truncated = outputStr.length > TOOL_OUTPUT_MAX_CHARS ? `${outputStr.slice(0, TOOL_OUTPUT_MAX_CHARS)}\n[...truncated]` : outputStr;
      return `Tool result: ${toolName}\nOutput: ${truncated}`;
    }
    if (step.type === 'text-delta') {
      return `Text: ${(step as { text?: string }).text ?? ''}`;
    }
    if (step.type === 'reasoning-delta') {
      return `Reasoning: ${(step as { text?: string }).text ?? ''}`;
    }
    return `${step.type}: ${JSON.stringify(step)}`;
  }

  private fallbackSummary(steps: StoredStreamPart[]): string {
    const toolCalls = steps.filter((s) => s.type === 'tool-call');
    const toolResults = steps.filter((s) => s.type === 'tool-result');
    const recentSteps = steps.slice(-10);
    return [
      'CHECKPOINT SUMMARY (fallback — AI summary unavailable)',
      '',
      `Completed ${toolCalls.length} tool calls with ${toolResults.length} results.`,
      '',
      'Recent activity:',
      ...recentSteps.map((s) => `- [${s.type}] ${this.stepToText(s).slice(0, 200)}`),
    ].join('\n');
  }
}
