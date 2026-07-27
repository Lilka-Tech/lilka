import { Injectable } from '@nestjs/common';
import { generateText, type LanguageModel } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { StoredStreamPart } from '@/server/shared/types/message-generation.type';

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
};

export type MidGenerationCompactionResult = {
  summary: string;
  retainedSteps: StoredStreamPart[];
};

@Injectable()
export class MidGenerationCompactionService {
  constructor(
    @InjectPinoLogger(MidGenerationCompactionService.name)
    private readonly logger: PinoLogger,
  ) {}

  async compact(input: MidGenerationCompactionInput): Promise<MidGenerationCompactionResult> {
    const { model, steps, contextWindow } = input;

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

    try {
      const summaryMaxTokens = Math.min(SUMMARY_MAX_TOKENS_CAP, Math.floor(contextWindow * SUMMARY_MAX_TOKENS_RATIO));
      const result = await generateText({
        model,
        system: input.systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
        maxTokens: summaryMaxTokens,
        temperature: 0.2,
      });

      const summary = result.text.trim();

      this.logger.info(
        `Mid-generation compaction completed: ${JSON.stringify({
          compactedSteps: stepsToCompact.length,
          retainedSteps: retainedSteps.length,
          summaryLength: summary.length,
        })}`,
      );

      return {
        summary: summary || this.fallbackSummary(stepsToCompact),
        retainedSteps,
      };
    } catch (error) {
      this.logger.error(`Mid-generation compaction failed, using fallback: ${error}`);
      return {
        summary: this.fallbackSummary(stepsToCompact),
        retainedSteps,
      };
    }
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
