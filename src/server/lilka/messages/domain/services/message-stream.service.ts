import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ExecutionJournalService, JournalReplayCursorError } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { replayStreamBudget, reserveStreamBytes, waitForStreamOperation } from '@/server/shared/helpers/http/stream-resource-budget';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';

export type TaskMessageStreamEvent = MessageStreamChunk & {
  id: string;
  sequence: number;
  partIndex?: number;
  cursor?: { executionId: string; sequence: number; partIndex: number };
  taskId: string;
  stepId: string;
  createdAt: string;
  executionId?: string;
  terminalWatermark?: number;
};

@Injectable()
export class MessageStreamService {
  constructor(
    @InjectPinoLogger(MessageStreamService.name)
    private readonly logger: PinoLogger,
    private readonly journal: ExecutionJournalService,
  ) {}

  releaseTask(taskId: string): void {
    void taskId;
  }

  publishTaskChunk(taskId: string, stepId: string, chunk: MessageStreamChunk): void {
    void taskId;
    void stepId;
    void chunk;
    // Delivery is read from the journal. This method remains synchronous for
    // producer compatibility and must never become a second persistence path.
  }

  async *subscribeTask(
    taskId: string,
    signal?: AbortSignal,
    options?: { executionId?: string | null; fromSequence?: number; fromPartIndex?: number },
  ): AsyncIterable<TaskMessageStreamEvent> {
    let executionId = options?.executionId ?? null;
    let lastSequence = Math.max(0, options?.fromSequence ?? 0);
    let lastPartIndex = options?.fromPartIndex;
    let emptyPolls = 0;
    this.logger.info(`taskId="${taskId}", executionId="${executionId ?? 'latest'}", fromSequence=${lastSequence}`);
    const releaseReplayWindow = reserveStreamBytes(replayStreamBudget, 4 * 64 * 1024 * 2 + 2048);
    let pendingRead: ReturnType<ExecutionJournalService['readTaskParts']> | undefined;
    try {
      while (!signal?.aborted) {
        let page: Awaited<ReturnType<ExecutionJournalService['readTaskParts']>>;
        try {
          pendingRead = this.journal.readTaskParts({ taskId, executionId, afterSequence: lastSequence, afterPartIndex: lastPartIndex });
          page = await waitForStreamOperation(pendingRead, signal);
          pendingRead = undefined;
        } catch (error) {
          if (signal?.aborted) return;
          pendingRead = undefined;
          if (!(error instanceof JournalReplayCursorError)) throw error;
          yield this.controlEvent(taskId, executionId ?? 'unknown', 'stream-resync-required', 0, { reason: error.message });
          executionId = null;
          lastSequence = 0;
          lastPartIndex = undefined;
          continue;
        }
        if (executionId && page.executionId && executionId !== page.executionId) {
          yield this.controlEvent(taskId, page.executionId, 'stream-resync-required', 0);
          executionId = page.executionId;
          lastSequence = 0;
          lastPartIndex = undefined;
          continue;
        }
        if (!executionId && page.executionId) {
          executionId = page.executionId;
          // A cursor without its epoch is unsafe after process restart.
          if (lastSequence > 0) {
            yield this.controlEvent(taskId, executionId, 'stream-resync-required', 0);
            lastSequence = 0;
            continue;
          }
        }
        if (page.gap && page.executionId) {
          yield this.controlEvent(taskId, page.executionId, 'stream-gap', lastSequence, {
            expectedAfterSequence: lastSequence,
            recoverySequence: page.recoverySequence ?? 0,
          });
          return;
        }
        for (const event of page.events) {
          yield {
            ...event.payload,
            id: event.id,
            executionId: event.executionId,
            sequence: event.sequence,
            partIndex: event.partIndex,
            cursor: event.cursor,
            taskId: event.taskId,
            stepId: event.stepId ?? 'unknown',
            modelCallId: event.modelCallId,
            createdAt: event.createdAt,
          } as unknown as TaskMessageStreamEvent;
          lastSequence = event.sequence;
        }
        // This iterator consumed every part of each returned batch. Reconnect cursors retain partIndex.
        lastPartIndex = undefined;
        emptyPolls = page.events.length === 0 ? emptyPolls + 1 : 0;
        if (page.terminal && page.events.length === 0 && page.executionId) {
          yield this.controlEvent(taskId, page.executionId, 'stream-terminal', page.watermark, { terminalWatermark: page.watermark });
          return;
        }
        await this.waitForPoll(signal, Math.min(100 * 2 ** Math.min(emptyPolls, 5), 2_000));
      }
    } finally {
      // An uncancellable driver read remains charged until it actually settles.
      if (pendingRead) void pendingRead.then(releaseReplayWindow, releaseReplayWindow);
      else releaseReplayWindow();
    }
  }

  private controlEvent(taskId: string, executionId: string, type: string, sequence: number, extra: Record<string, unknown> = {}): TaskMessageStreamEvent {
    return {
      id: `${executionId}:${type}:${sequence}`,
      executionId,
      sequence,
      taskId,
      stepId: 'system',
      type,
      createdAt: new Date().toISOString(),
      ...extra,
    } as TaskMessageStreamEvent;
  }

  private waitForPoll(signal?: AbortSignal, delayMs = 100): Promise<void> {
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', finish);
        resolve();
      };
      const timer = setTimeout(finish, delayMs);
      if (signal?.aborted) finish();
      else signal?.addEventListener('abort', finish, { once: true });
    });
  }
}
