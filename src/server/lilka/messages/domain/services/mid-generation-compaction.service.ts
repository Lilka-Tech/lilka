import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { LanguageModel } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ContextCheckpointService } from '@/server/lilka/execution-traces/domain/services/context-checkpoint.service';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/domain/services/execution-trace.service';
import { traceSourceReference } from '@/server/lilka/execution-traces/domain/services/trace-source-reference';
import type { StoredStreamPart } from '@/server/shared/types/message-generation.type';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';

const MID_GENERATION_COMPACTION_PROMPT = `You are performing a CONTEXT CHECKPOINT COMPACTION of your own tool call history.

Summarize the work you have done so far in this execution. The summary will replace all previous tool calls in your context, and you will resume from it.

Include:
- What you have accomplished (files read, changes made, commands run)
- Key findings and decisions made
- Current state of progress toward the goal
- What remains to be done (immediate next steps)
- Critical artifacts: exact file paths, line numbers, error messages, command outputs that you need to continue

Rules:
- Copy verbatim any file paths, error messages, or exact values you'll need later.
- Do not invent facts.
- Maximize information density; zero filler.
- Title it CHECKPOINT SUMMARY.`;

const RETAINED_STEPS_CONTEXT_RATIO = 0.2;
const SUMMARY_MAX_TOKENS_RATIO = 0.25;
const SUMMARY_MAX_TOKENS_CAP = 2048;
const TOOL_INPUT_MAX_CHARS = 4000;
const TOOL_OUTPUT_MAX_CHARS = 4000;

export type MidGenerationCompactionInput = {
  model: LanguageModel;
  systemPrompt: string;
  userPrompt: string;
  steps: StoredStreamPart[];
  contextWindow: number;
  taskId?: string;
  stepId?: string | null;
  modelMetadata?: Record<string, unknown> | null;
  compactionIteration?: number;
};

export type MidGenerationCompactionResult = {
  summary: string;
  retainedSteps: StoredStreamPart[];
  checkpointId?: string;
  checkpointVersion?: number;
};

@Injectable()
export class MidGenerationCompactionService {
  constructor(
    @InjectPinoLogger(MidGenerationCompactionService.name)
    private readonly logger: PinoLogger,
    private readonly checkpoints: ContextCheckpointService,
    private readonly executionTraces: ExecutionTraceService,
  ) {}

  async compact(input: MidGenerationCompactionInput): Promise<MidGenerationCompactionResult> {
    const { model, steps, contextWindow } = input;
    if (!input.taskId) throw new Error('MID_GENERATION_CHECKPOINT_OWNER_REQUIRED');

    this.logger.info(`Mid-generation compaction started: ${JSON.stringify({ steps: steps.length, contextWindow })}`);

    const retainedCount = this.computeRetainedStepCount(steps, contextWindow);
    const stepsToCompact = steps.slice(0, steps.length - retainedCount);
    const retainedSteps = steps.slice(steps.length - retainedCount);

    const stepsText = this.formatStepsForSummary(stepsToCompact);
    const userPrompt = [
      MID_GENERATION_COMPACTION_PROMPT,
      '',
      '## Your goal (for context)',
      input.userPrompt,
      '',
      '## Tool call history to summarize',
      stepsText,
    ].join('\n');

    let summary: string;
    let fallbackUsed = false;
    let summaryFailure: unknown;
    try {
      const { generateText } = await loadAiRuntime();
      const summaryMaxTokens = Math.min(SUMMARY_MAX_TOKENS_CAP, Math.floor(contextWindow * SUMMARY_MAX_TOKENS_RATIO));
      const result = await generateText({
        model,
        system: input.systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
        maxOutputTokens: summaryMaxTokens,
        temperature: 0.2,
      });

      summary = result.text.trim();
      if (!summary) {
        fallbackUsed = true;
        summaryFailure = new Error('Compaction model returned an empty summary');
        summary = this.fallbackSummary(stepsToCompact);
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
    }

    if (summaryFailure) {
      await this.persistFailedCheckpoint(input, stepsToCompact, retainedSteps, summaryFailure);
    }
    const checkpoint = await this.persistCheckpoint({
      input,
      stepsToCompact,
      retainedSteps,
      summary,
      fallbackUsed,
    });
    return {
      summary,
      retainedSteps,
      checkpointId: checkpoint.id,
      checkpointVersion: checkpoint.version,
    };
  }

  private async persistFailedCheckpoint(
    input: MidGenerationCompactionInput,
    stepsToCompact: StoredStreamPart[],
    retainedSteps: StoredStreamPart[],
    failure: unknown,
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
    const text = this.stepToText(step);
    return Math.ceil(text.length / 4);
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
