import { createHash } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { LanguageModel } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ContextCheckpointService } from '@/server/lilka/execution-traces/application/services/context-checkpoint.service';
import { ExecutionJournalService } from '@/server/lilka/execution-traces/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/execution-traces/application/services/execution-trace.service';
import type { ContextCheckpointEntity } from '@/server/lilka/execution-traces/domain/entities/context-checkpoint.entity';
import { LifecycleHookEmitter } from '@/server/lilka/system-behaviors/application/services/lifecycle-hook-emitter.service';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import { isGenerationBlocked } from '@/server/shared/modules/ai/generation-execution-policy';
import { CODEX_COMPACTION_PROMPT } from '@/server/shared/prompts/codex-compaction.prompt';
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
    private readonly historyWindow: ConversationHistoryWindowService,
    private readonly checkpoints: ContextCheckpointService,
    @InjectPinoLogger(ConversationCompactionService.name)
    private readonly logger: PinoLogger,
    private readonly moduleRef: ModuleRef,
    @Optional() private readonly systemBehaviors?: SystemBehaviorService,
    @Optional() private readonly executionJournal?: ExecutionJournalService,
    @Optional() private readonly executionTraces?: ExecutionTraceService,
  ) {}

  async compact(input: {
    conversationId: UUID;
    existingCheckpoint: ContextCheckpointEntity | null;
    messages: MessageEntity[];
    agentModel?: LanguageModel | null;
    compressionSystemPrompt?: string;
    compressionTaskPrompt?: string;
    focusInstruction?: string;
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

    const compactionTrigger = input.existingCheckpoint ? 'auto' : 'manual';
    if (input.projectId) {
      this.fireLifecycleHook({
        hookEvent: 'PreCompact',
        projectId: input.projectId,
        conversationId: input.conversationId,
        sessionId: input.conversationId,
        compactionTrigger,
      });
    }
    const behavior = await this.systemBehaviors?.resolve('context-compression', input.projectId);
    if (behavior?.enabled === false) return input.existingCheckpoint;
    const systemPrompt = input.compressionSystemPrompt ?? behavior?.prompts.systemPrompt ?? behavior?.prompts.conversation;
    const taskPrompt = input.compressionTaskPrompt ?? behavior?.prompts.taskPrompt;
    const sourceReferences = input.messages.map((message) => `message:${message.id}`);
    const rangeKey = createHash('sha256').update(JSON.stringify(sourceReferences)).digest('hex');
    const summaryResult = await this.generateSummary(
      input.existingCheckpoint?.summary ?? null,
      input.messages,
      input.agentModel ?? null,
      systemPrompt,
      taskPrompt,
      input.focusInstruction,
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
          compressionPromptRevision: behavior?.promptRevision,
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
        compressionPromptRevision: behavior?.promptRevision,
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
    if (input.projectId) {
      this.fireLifecycleHook({
        hookEvent: 'PostCompact',
        projectId: input.projectId,
        conversationId: input.conversationId,
        sessionId: input.conversationId,
        compactionTrigger,
      });
    }
    return checkpoint;
  }

  private async generateSummary(
    existingSummary: string | null,
    messages: MessageEntity[],
    agentModel: LanguageModel | null,
    configuredPrompt: string | undefined,
    taskPrompt: string | undefined,
    focusInstruction: string | undefined,
    audit: { traceId: string | null; idempotencyKey: string; modelMetadata: Record<string, unknown> | null },
  ): Promise<SummaryResult> {
    const userPrompt = this.buildPrompt(existingSummary, messages, configuredPrompt, taskPrompt, focusInstruction);
    const failures: SummaryAttemptFailure[] = [];

    if (agentModel && !isGenerationBlocked()) {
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

    return { summary: this.fallbackSummary(existingSummary, messages), fallbackUsed: true, failures };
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

  private buildPrompt(
    existingSummary: string | null,
    messages: MessageEntity[],
    configuredPrompt?: string,
    taskPrompt?: string,
    focusInstruction?: string,
  ): string {
    const focus = focusInstruction?.trim();
    return [
      configuredPrompt ?? CODEX_COMPACTION_PROMPT,
      taskPrompt?.trim() ? taskPrompt.trim() : '',
      focus ? `## Focus for this compaction (prioritize and preserve detail on this)\n${focus}` : '',
      existingSummary ? `## Previous compaction summary (integrate still-relevant parts)\n${existingSummary}` : '',
      `## Messages to incorporate into the new summary\n${this.formatMessages(messages)}`,
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  private fallbackSummary(existingSummary: string | null, messages: MessageEntity[]): string {
    const text = [existingSummary ? `Previous summary:\n${existingSummary}` : null, `Compacted conversation:\n${this.formatMessages(messages)}`]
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

  private fireLifecycleHook(input: {
    hookEvent: 'PreCompact' | 'PostCompact';
    projectId: string;
    conversationId: string;
    sessionId: string;
    compactionTrigger: 'manual' | 'auto';
  }): void {
    try {
      this.moduleRef.get(LifecycleHookEmitter, { strict: false }).emit(input);
    } catch {
      // Lifecycle hooks are optional during bootstrap.
    }
  }
}
