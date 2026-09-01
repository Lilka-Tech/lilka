import { createHash } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import type { LanguageModel } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ContextCheckpointEntity } from '@/server/lilka/execution-traces/domain/entities/context-checkpoint.entity';
import { ContextCheckpointService } from '@/server/lilka/execution-traces/domain/services/context-checkpoint.service';
import { ExecutionJournalService } from '@/server/lilka/execution-traces/domain/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/domain/services/execution-trace.service';
import { MemoryManagementAiContract, MemoryManagementConfigContract } from '@/server/lilka/memories/domain/contracts/memory-management-ai.contract';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/domain/services/system-behavior.service';
import type { UUID } from '@/server/shared/types/uuid';
import type { MessageEntity } from '../entities/message.entity';
import { ConversationHistoryWindowService } from './conversation-history-window.service';

const SUMMARY_MAX_OUTPUT_TOKENS = 1600;
const FALLBACK_SUMMARY_MAX_CHARS = 6000;

type SummaryAttemptFailure = {
  provider: 'agent-model' | 'memory-manager';
  error: unknown;
  modelCallId?: string;
  contextSnapshotId?: string;
};

type SummaryResult = {
  summary: string;
  fallbackUsed: boolean;
  failures: SummaryAttemptFailure[];
  modelCallId?: string;
  contextSnapshotId?: string;
};

@Injectable()
export class ConversationCompactionService {
  constructor(
    private readonly managementConfig: MemoryManagementConfigContract,
    private readonly managementAi: MemoryManagementAiContract,
    private readonly historyWindow: ConversationHistoryWindowService,
    private readonly checkpoints: ContextCheckpointService,
    @InjectPinoLogger(ConversationCompactionService.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly systemBehaviors?: SystemBehaviorService,
    @Optional() private readonly executionJournal?: ExecutionJournalService,
    @Optional() private readonly executionTraces?: ExecutionTraceService,
  ) {}

  async compact(input: {
    conversationId: UUID;
    existingCheckpoint: ContextCheckpointEntity | null;
    messages: MessageEntity[];
    agentModel?: LanguageModel | null;
    modelMetadata?: Record<string, unknown> | null;
    projectId?: UUID | null;
    traceId?: string | null;
  }): Promise<ContextCheckpointEntity | null> {
    if (input.messages.length === 0) return input.existingCheckpoint;

    this.logger.info(
      `Compacting conversation context: ${JSON.stringify({
        conversationId: input.conversationId,
        existing: Boolean(input.existingCheckpoint),
        messages: input.messages.length,
        usingAgentModel: Boolean(input.agentModel),
      })}`,
    );

    const behavior = await this.systemBehaviors?.resolve('context-compression', input.projectId);
    if (behavior?.enabled === false) return input.existingCheckpoint;
    const sourceReferences = input.messages.map((message) => `message:${message.id}`);
    const rangeKey = createHash('sha256').update(JSON.stringify(sourceReferences)).digest('hex');
    const summaryResult = await this.generateSummary(
      input.existingCheckpoint?.summary ?? null,
      input.messages,
      input.agentModel ?? null,
      behavior?.prompts.conversation,
      { traceId: input.traceId ?? null, idempotencyKey: rangeKey, modelMetadata: input.modelMetadata ?? null },
    );
    const summary = summaryResult.summary;
    const sourceTokens = this.historyWindow.estimateMessagesTokens(input.messages);
    const summaryTokenEstimate = this.historyWindow.estimateTextTokens(summary);
    const tokensBefore = (input.existingCheckpoint?.tokensBefore ?? 0) + sourceTokens;
    for (const [attempt, failure] of summaryResult.failures.entries()) {
      await this.checkpoints.append({
        ownerType: 'conversation',
        ownerId: input.conversationId,
        idempotencyKey: `${rangeKey}:failed:${attempt}:${failure.provider}`,
        reason: `conversation-summary-${failure.provider}-failed`,
        status: 'failed',
        sourceReferences,
        tokensBefore,
        modelMetadata: {
          ...(input.modelMetadata ?? {}),
          summaryProvider: failure.provider,
          compressionPromptVersion: behavior?.defaultVersion ?? 'conversation-compaction/v1',
          compressionPromptVariant: 'conversation',
        },
        policyVersion: 'conversation-compaction/v1',
        traceId: input.traceId,
        modelCallId: failure.modelCallId,
        contextSnapshotId: failure.contextSnapshotId,
        sources: sourceReferences.map((_, index) => ({ disposition: 'compacted' as const, sourceMessageId: input.messages[index]?.id ?? null })),
        failure: failure.error,
      });
    }
    const checkpoint = await this.checkpoints.append({
      ownerType: 'conversation',
      ownerId: input.conversationId,
      idempotencyKey: rangeKey,
      reason: summaryResult.fallbackUsed ? 'conversation-context-window-fallback' : 'conversation-context-window',
      sourceReferences,
      summary,
      tokensBefore,
      summaryTokens: summaryTokenEstimate,
      tokensAfter: summaryTokenEstimate,
      modelMetadata: {
        ...(input.modelMetadata ?? {}),
        compressionPromptVersion: behavior?.defaultVersion ?? 'conversation-compaction/v1',
        compressionPromptVariant: 'conversation',
      },
      policyVersion: 'conversation-compaction/v1',
      traceId: input.traceId,
      modelCallId: summaryResult.modelCallId,
      contextSnapshotId: summaryResult.contextSnapshotId,
      sources: sourceReferences.map((_, index) => ({ disposition: 'compacted' as const, sourceMessageId: input.messages[index]?.id ?? null })),
    });
    if (input.traceId && this.executionTraces) {
      await this.executionTraces.appendExecutionEvent(input.traceId, {
        type: 'context.compaction.completed',
        source: 'context',
        modelCallId: summaryResult.modelCallId,
        checkpointId: checkpoint.id,
        idempotencyKey: `context-compaction:${checkpoint.id}:completed`,
        payload: {
          activityId: `conversation:${checkpoint.id}`,
          scope: 'conversation',
          checkpointId: checkpoint.id,
          modelCallId: summaryResult.modelCallId ?? null,
          fallbackUsed: summaryResult.fallbackUsed,
          summary,
          tokensBefore,
          tokensAfter: summaryTokenEstimate,
        },
      });
    }
    return checkpoint;
  }

  private async generateSummary(
    existingSummary: string | null,
    messages: MessageEntity[],
    agentModel: LanguageModel | null,
    configuredPrompt: string | undefined,
    audit: { traceId: string | null; idempotencyKey: string; modelMetadata: Record<string, unknown> | null },
  ): Promise<SummaryResult> {
    const userPrompt = this.buildPrompt(existingSummary, messages, configuredPrompt);
    const failures: SummaryAttemptFailure[] = [];

    if (agentModel) {
      const call = await this.startCompactionCall(audit, 'agent-model', userPrompt, 1);
      try {
        const { generateText } = await loadAiRuntime();
        const result = await generateText({
          model: agentModel,
          messages: [{ role: 'user', content: userPrompt }],
          maxOutputTokens: SUMMARY_MAX_OUTPUT_TOKENS,
          temperature: 0.2,
        });
        const trimmed = result.text.trim();
        if (trimmed.length > 0) {
          await this.completeCompactionCall(call.modelCallId, { summary: trimmed, usage: result.usage });
          return { summary: trimmed, fallbackUsed: false, failures, ...call };
        }
        const error = new Error('Agent compaction model returned an empty summary');
        await this.failCompactionCall(call?.modelCallId, error);
        failures.push({ provider: 'agent-model', error, ...call });
      } catch (error) {
        await this.failCompactionCall(call?.modelCallId, error);
        failures.push({ provider: 'agent-model', error, ...call });
        this.logger.warn(`Conversation compaction with agent model failed, falling back: ${error}`);
      }
    }

    const config = await this.managementConfig.query();

    if (!config) {
      this.logger.warn('Conversation compaction skipped AI summary because Memory Manager has no configured model');
      failures.push({ provider: 'memory-manager', error: new Error('Memory Manager has no configured model') });
      return { summary: this.fallbackSummary(existingSummary, messages), fallbackUsed: true, failures };
    }

    const call = await this.startCompactionCall(audit, 'memory-manager', userPrompt, 2, config.agentId);
    try {
      const summary = await this.managementAi.generateText({
        config: {
          ...config,
          systemPrompt: '',
          temperature: 0.2,
        },
        userPrompt,
        maxOutputTokens: SUMMARY_MAX_OUTPUT_TOKENS,
      });

      const trimmed = summary.trim();
      if (trimmed.length > 0) {
        await this.completeCompactionCall(call.modelCallId, { summary: trimmed });
        return { summary: trimmed, fallbackUsed: false, failures, ...call };
      }
      const error = new Error('Memory Manager compaction model returned an empty summary');
      await this.failCompactionCall(call?.modelCallId, error);
      failures.push({ provider: 'memory-manager', error, ...call });
      return { summary: this.fallbackSummary(existingSummary, messages), fallbackUsed: true, failures };
    } catch (error) {
      await this.failCompactionCall(call.modelCallId, error);
      failures.push({ provider: 'memory-manager', error, ...call });
      this.logger.error(`Conversation compaction with Memory Manager also failed: ${error}`);
      return { summary: this.fallbackSummary(existingSummary, messages), fallbackUsed: true, failures };
    }
  }

  private async startCompactionCall(
    audit: { traceId: string | null; idempotencyKey: string; modelMetadata: Record<string, unknown> | null },
    providerKind: string,
    prompt: string,
    backendAttempt: number,
    modelId?: string | null,
  ): Promise<{ modelCallId?: string; contextSnapshotId?: string }> {
    if (!audit.traceId || !this.executionJournal || !this.executionTraces) return {};
    const call = await this.executionJournal.startModelCall({
      executionId: audit.traceId,
      idempotencyKey: `compaction:${audit.idempotencyKey}:${providerKind}`,
      phase: 'compaction',
      backendAttempt,
      providerKind,
      modelId: modelId ?? (typeof audit.modelMetadata?.modelId === 'string' ? audit.modelMetadata.modelId : null),
    });
    const snapshot = await this.executionTraces.captureConversationContext(audit.traceId, {
      modelCallId: call.id,
      context: { kind: 'context-compaction-request', scope: 'conversation', messages: [{ role: 'user', content: prompt }] },
    });
    await this.executionJournal.markModelCallSent(call.id);
    return { modelCallId: call.id, contextSnapshotId: snapshot?.id };
  }

  private async failCompactionCall(modelCallId: string | undefined, error: unknown): Promise<void> {
    if (!modelCallId || !this.executionJournal) return;
    await this.executionJournal.closeModelCall(modelCallId, 'failed', { error: error instanceof Error ? error.message : String(error) });
  }

  private async completeCompactionCall(modelCallId: string | undefined, payload: unknown): Promise<void> {
    if (!modelCallId || !this.executionJournal) return;
    await this.executionJournal.closeModelCall(modelCallId, 'completed', payload);
  }

  private buildPrompt(existingSummary: string | null, messages: MessageEntity[], configuredPrompt?: string): string {
    return [
      configuredPrompt ?? 'You are now performing a CONTEXT CHECKPOINT COMPACTION. Tools access is disabled. Output nothing but the summary handoff contents.',
      '',
      'Write an executive summary handoff for the next LLM to continue seamlessly in your place. It will inherit the exact runtime state but will be unaware of it. It will forget all prior communication, including your own responses to the user!',
      '',
      'In the PREVIOUSLY section, include:',
      '- Timeline overview of the communication, major turns, and key decisions.',
      '- Work completed, including outcomes/evidence when available.',
      '- Reasoning/tradeoffs behind the chosen approach.',
      '- Key insights/findings and guiding feedback.',
      '- Important context that constrains correctness.',
      '',
      'In the CURRENT TASK section, include:',
      '- Current objective and the exact state and status of progress.',
      '- What has been done and what still remains (immediate next steps).',
      '- State snapshot (current task only; copy delicate information verbatim):',
      '  - file paths, symbols, exact commands executed, error messages',
      '  - tool call results that inform the next step',
      '  - critical artifacts needed to continue safely',
      '  - immediate re-validation checks to run on resume if state may be stale',
      '- If there is nothing left to do, indicate that clearly.',
      '',
      'Rules:',
      '- Prefer qualified references such as file:line-range.',
      '- Critical or delicate information (e.g., exact commands/errors, file paths, decisions) should be copied verbatim.',
      '- Do not invent facts. If there is a conflict, preserve the most recent version.',
      '- If you yourself began from such a summary, integrate any still-relevant parts.',
      '- Title it CONTEXT CHECKPOINT SUMMARY. Maximize information density; zero filler.',
      '',
      existingSummary ? `## Previous compaction summary (integrate still-relevant parts)\n${existingSummary}` : '',
      `## Messages to incorporate into the new summary\n${this.formatMessages(messages)}`,
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  private fallbackSummary(existingSummary: string | null, messages: MessageEntity[]): string {
    const text = [existingSummary ? `Resumo anterior:\n${existingSummary}` : null, `Trecho compactado:\n${this.formatMessages(messages)}`]
      .filter(Boolean)
      .join('\n\n')
      .trim();
    if (text.length <= FALLBACK_SUMMARY_MAX_CHARS) return text;
    return text.slice(text.length - FALLBACK_SUMMARY_MAX_CHARS).trim();
  }

  private formatMessages(messages: MessageEntity[]): string {
    return messages
      .map((message) => {
        const content = message.input ?? message.output ?? (typeof message.content === 'string' ? message.content : JSON.stringify(message.content));
        return `### ${message.role} ${message.createdAt.toISOString()}\n${content}`;
      })
      .join('\n\n');
  }
}
