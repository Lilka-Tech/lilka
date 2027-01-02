/** Committed-only per-child inference journal. No parent-buffer dependency. */
import { createHash, randomUUID } from 'node:crypto';
import type { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import type { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import { DEFAULT_JOURNAL_PART_MAX_BYTES, JournalPartBuffer } from '@/server/lilka/messages/journal/application/services/journal-part-buffer';
import { pruneStreamChunk } from '@/server/lilka/tools/domain/services/tool-output-pruner';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';

/** One actual inference attempt, scoped to a persisted inline child identity. */
export class InlineChildJournalAttempt {
  private readonly buffer: JournalPartBuffer;
  private settled = false;
  private normalStop = false;
  markNormalStop = () => {
    this.normalStop = true;
  };
  private constructor(
    private readonly journal: ExecutionJournalService,
    readonly executionId: string,
    readonly modelCallId: string,
    private readonly signal?: AbortSignal,
  ) {
    this.buffer = new JournalPartBuffer(journal, executionId, modelCallId, 16, DEFAULT_JOURNAL_PART_MAX_BYTES, { signal });
  }
  static async prepare(
    journal: ExecutionJournalService,
    traces: ExecutionTraceService,
    input: {
      projectId: string | null;
      principalId?: string;
      conversationId: string;
      generationRunId: string;
      attempt?: number;
      modelId: string;
      signal?: AbortSignal;
    },
  ) {
    // Caller derives identity from PersistedInlineSubagent, NOT untrusted model arguments.
    const trace = await traces.ensureConversationTrace(input);
    const call = await journal.startModelCall({
      executionId: trace.id,
      idempotencyKey: `inline:${input.conversationId}:run:${input.generationRunId}:attempt:${randomUUID()}`,
      backendAttempt: input.attempt ?? 1,
      providerKind: 'model',
      modelId: input.modelId,
    });
    return new InlineChildJournalAttempt(journal, trace.id, call.id, input.signal);
  }
  beforeDispatch = async () => {
    this.signal?.throwIfAborted();
    await this.journal.markModelCallSent(this.modelCallId);
    this.signal?.throwIfAborted();
  };
  async *track(
    source: AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown>,
  ): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    let complete = false;
    let primary: unknown;
    try {
      for (;;) {
        const next = await source.next();
        if (next.done) {
          if (this.signal?.aborted || next.value.finishReason === 'error')
            await this.buffer.settleFailure(this.signal?.reason ?? new Error('INLINE_CHILD_GENERATION_FAILED'));
          else await this.buffer.flush();
          await this.journal.closeModelCall(
            this.modelCallId,
            this.signal?.aborted ? 'cancelled' : next.value.finishReason === 'error' ? 'failed' : 'completed',
          );
          this.buffer.cancel(new Error('INLINE_CHILD_JOURNAL_SETTLED'));
          this.settled = true;
          complete = true;
          return next.value;
        }
        yield await this.buffer.append(pruneStreamChunk(next.value));
      }
    } catch (error) {
      primary = error;
      throw error;
    } finally {
      if (!complete) {
        // No parent-buffer dependency. Wait actual child finalization and writer;
        // cancelling the waiter is not proof the SQLite operation has settled.
        try {
          await source.return({ text: '', streamParts: [] });
        } catch (error) {
          primary ??= error;
        }
        if (!primary && !this.signal?.aborted && this.normalStop) {
          try {
            await this.buffer.flush();
          } catch (error) {
            primary ??= error;
            try {
              await this.buffer.settleFailure(primary);
            } catch (settlement) {
              primary ??= settlement;
            }
          }
        } else {
          try {
            await this.buffer.settleFailure(primary ?? this.signal?.reason ?? new Error('INLINE_CHILD_INTERRUPTED'));
          } catch (error) {
            primary ??= error;
          }
        }
        try {
          await this.journal.closeModelCall(
            this.modelCallId,
            this.signal?.aborted ? 'cancelled' : primary ? 'failed' : this.normalStop ? 'completed' : 'cancelled',
          );
        } catch (error) {
          primary ??= error;
        }
        this.buffer.cancel(new Error('INLINE_CHILD_JOURNAL_SETTLED'));
        this.settled = true;
        // biome-ignore lint/correctness/noUnsafeFinally: preserve the primary failure after settling buffers.
        if (primary) throw primary;
      }
    }
  }
  assertSettled() {
    if (!this.settled) throw new Error('INLINE_CHILD_JOURNAL_NOT_SETTLED');
  }
}

/** Stable across cancellation, commit ambiguity and a later boot recovery. */
export function inlineAssistantId(runId: string): UUID {
  const bytes = createHash('sha256')
    .update('lilka-inline-assistant:' + runId)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 0x50;
  bytes[8] = (bytes[8] & 63) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` as UUID;
}
