import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { UUID } from '@/server/shared/types/uuid';

/**
 * A single subagent → parent question waiting to be answered by the parent's
 * coordination loop. The subagent that asked is blocked on the promise returned
 * by {@link SubagentDialogueCoordinator.enqueueQuestion} until the parent submits
 * an answer (or the question is cancelled/aborted). The parent loop only needs
 * the question data below to produce an answer.
 */
export type PendingSubagentQuestion = {
  runId: UUID;
  subagentId: string;
  questionId: string;
  depth: number;
  question: string;
  context?: string;
};

export type SubagentQuestionOutcome = { status: 'answered'; answer: string } | { status: 'cancelled'; reason?: string } | { status: 'error'; error: string };

type QueuedQuestion = PendingSubagentQuestion & {
  resolve: (outcome: SubagentQuestionOutcome) => void;
  abortCleanup?: () => void;
  settled: boolean;
};

/**
 * Engine-agnostic harness for the subagent↔parent dialogue.
 *
 * Multiple workers can run concurrently and each may call `ask_parent`, which
 * enqueues a question and blocks on the returned promise. The parent's
 * coordination loop drains the queue with `nextPending` and answers ONE question
 * at a time via `submitAnswer` (serialization is required because the parent
 * keeps a single accumulated context and cannot generate two coherent answers on
 * the same context in parallel).
 *
 * This mirrors {@link AcpUserPromptCoordinator} (which is ACP-only and answers to
 * the human user) but is reusable by any engine (direct model or ACP) and routes
 * questions to the parent agent instead of the user. Questions are keyed by
 * `questionId` and grouped in a FIFO queue per `runId`.
 */
@Injectable()
export class SubagentDialogueCoordinator {
  /** FIFO queue of unanswered questions per generation run. */
  private readonly queues = new Map<UUID, QueuedQuestion[]>();
  /** Fast lookup of a queued question by its id (for answer/cancel by id). */
  private readonly byQuestionId = new Map<string, QueuedQuestion>();
  /** Wakes up a parent loop that is waiting on an empty queue when a new question arrives. */
  private readonly waiters = new Map<UUID, Array<() => void>>();
  /**
   * Keys (parent conversation ids) that currently have a parent turn draining their queue. Used so
   * the idle-parent starter is invoked at most once per in-flight parent turn: a second question
   * arriving while the parent is still answering piggy-backs on the live turn instead of starting
   * another one.
   */
  private readonly drainingKeys = new Set<UUID>();
  /**
   * Starts (or resumes) a parent turn for an IDLE parent conversation so it can answer a question a
   * persisted subagent raised while the parent has no active generation. Resolved pai↔filho by the
   * parent conversation id. Wired by the generation runtime; absent in pure unit setups.
   */
  private idleParentStarter?: (parentConversationId: UUID) => void;

  /**
   * Registers the callback that starts a parent turn for an idle parent conversation. The runtime
   * wires this to the conversation generation flow; the started turn drains this coordinator (keyed
   * by the parent conversation id) and submits an answer.
   */
  setIdleParentStarter(starter: (parentConversationId: UUID) => void): void {
    this.idleParentStarter = starter;
  }

  /**
   * Marks a parent turn as actively draining the queue for a key (a run id or a parent conversation
   * id). The runtime calls this when a parent turn begins consuming questions, and {@link endDrain}
   * when it finishes, so idle-parent turns are only started once per in-flight turn.
   */
  beginDrain(key: UUID): void {
    this.drainingKeys.add(key);
  }

  /** Clears the draining flag for a key (see {@link beginDrain}). */
  endDrain(key: UUID): void {
    this.drainingKeys.delete(key);
  }

  /** True when a parent turn is already draining the queue for the key. */
  isDraining(key: UUID): boolean {
    return this.drainingKeys.has(key);
  }

  /**
   * Enqueue a question from a PERSISTED subagent addressed to its parent conversation, resolving
   * pai↔filho by `parentConversationId`. Unlike {@link enqueueQuestion} (which keys by an active
   * generation run), this keys the queue by the parent conversation id so an idle parent can answer:
   * if no parent turn is currently draining that key, the registered idle-parent starter is invoked
   * to begin a parent turn. Returns a promise that resolves when the parent answers (or the question
   * is cancelled/aborted).
   */
  enqueueParentConversationQuestion(input: {
    parentConversationId: UUID;
    questionId?: string;
    subagentId: string;
    depth: number;
    question: string;
    context?: string;
    abortSignal?: AbortSignal;
  }): { questionId: string; promise: Promise<SubagentQuestionOutcome> } {
    const enqueued = this.enqueueQuestionWithId({
      runId: input.parentConversationId,
      questionId: input.questionId ?? randomUUID(),
      subagentId: input.subagentId,
      depth: input.depth,
      question: input.question,
      context: input.context,
      abortSignal: input.abortSignal,
    });
    // The parent is idle (no live turn draining its queue): start one so the question gets answered.
    if (!this.isDraining(input.parentConversationId)) {
      this.idleParentStarter?.(input.parentConversationId);
    }
    return enqueued;
  }

  /**
   * Enqueue a question from a subagent and return a promise that resolves once
   * the parent answers it (or it is cancelled/aborted). Called on the worker side
   * inside the `ask_parent` interception.
   */
  enqueueQuestion(input: { runId: UUID; subagentId: string; depth: number; question: string; context?: string; abortSignal?: AbortSignal }): {
    questionId: string;
    promise: Promise<SubagentQuestionOutcome>;
  } {
    return this.enqueueQuestionWithId({ ...input, questionId: randomUUID() });
  }

  /**
   * Like {@link enqueueQuestion} but with a caller-supplied `questionId`. Used
   * when the question id has already been emitted to the client (e.g. in a
   * `subagent-question` stream event) so the queued question and the event share
   * the same id.
   */
  enqueueQuestionWithId(input: {
    runId: UUID;
    questionId: string;
    subagentId: string;
    depth: number;
    question: string;
    context?: string;
    abortSignal?: AbortSignal;
  }): {
    questionId: string;
    promise: Promise<SubagentQuestionOutcome>;
  } {
    const questionId = input.questionId;
    let resolveFn!: (outcome: SubagentQuestionOutcome) => void;
    const promise = new Promise<SubagentQuestionOutcome>((resolve) => {
      resolveFn = resolve;
    });

    const queued: QueuedQuestion = {
      runId: input.runId,
      subagentId: input.subagentId,
      questionId,
      depth: input.depth,
      question: input.question,
      context: input.context,
      resolve: resolveFn,
      settled: false,
    };

    this.byQuestionId.set(questionId, queued);
    const queue = this.queues.get(input.runId) ?? [];
    queue.push(queued);
    this.queues.set(input.runId, queue);

    if (input.abortSignal) {
      const onAbort = () => this.settle(questionId, { status: 'cancelled', reason: 'aborted' });
      if (input.abortSignal.aborted) {
        onAbort();
      } else {
        input.abortSignal.addEventListener('abort', onAbort, { once: true });
        queued.abortCleanup = () => input.abortSignal?.removeEventListener('abort', onAbort);
      }
    }

    this.wakeWaiters(input.runId);
    return { questionId, promise };
  }

  /** True when the run has at least one unanswered question in its queue. */
  hasPending(runId: UUID): boolean {
    const queue = this.queues.get(runId);
    return Boolean(queue && queue.length > 0);
  }

  /** Number of unanswered questions currently queued for the run. */
  pendingCount(runId: UUID): number {
    return this.queues.get(runId)?.length ?? 0;
  }

  /**
   * Return the next queued question WITHOUT removing it, or `null` if the queue
   * is empty. The parent loop peeks a question, generates an answer, then calls
   * `submitAnswer` (which dequeues it). Peeking keeps the queue authoritative for
   * `hasPending`/cancellation until the answer is actually produced.
   */
  peekNext(runId: UUID): PendingSubagentQuestion | null {
    const queue = this.queues.get(runId);
    if (!queue || queue.length === 0) return null;
    const head = queue[0];
    return this.toPending(head);
  }

  /**
   * Await the next queued question for the run. Resolves immediately if one is
   * already queued; otherwise waits until a question is enqueued, or resolves
   * `null` when `abortSignal` fires (so the parent loop can exit cleanly).
   */
  async waitForNext(runId: UUID, abortSignal?: AbortSignal): Promise<PendingSubagentQuestion | null> {
    const immediate = this.peekNext(runId);
    if (immediate) return immediate;
    if (abortSignal?.aborted) return null;

    return new Promise<PendingSubagentQuestion | null>((resolve) => {
      const waiter = () => {
        cleanup();
        resolve(this.peekNext(runId));
      };
      const onAbort = () => {
        cleanup();
        resolve(null);
      };
      const cleanup = () => {
        const list = this.waiters.get(runId);
        if (list) {
          const idx = list.indexOf(waiter);
          if (idx >= 0) list.splice(idx, 1);
          if (list.length === 0) this.waiters.delete(runId);
        }
        abortSignal?.removeEventListener('abort', onAbort);
      };
      const list = this.waiters.get(runId) ?? [];
      list.push(waiter);
      this.waiters.set(runId, list);
      abortSignal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  /** Answer a queued question by id, unblocking the asking subagent. */
  submitAnswer(questionId: string, answer: string): void {
    this.settle(questionId, { status: 'answered', answer });
  }

  /** Fail a queued question by id (e.g. the parent turn errored or timed out). */
  failQuestion(questionId: string, error: string): void {
    this.settle(questionId, { status: 'error', error });
  }

  /** Cancel a single queued question by id. */
  cancelQuestion(questionId: string, reason = 'cancelled'): void {
    this.settle(questionId, { status: 'cancelled', reason });
  }

  /**
   * Cancel every queued question for the run. Called when the parent generation
   * is cancelled/aborted so no worker stays blocked on a promise that will never
   * be answered.
   */
  cancelAll(runId: UUID, reason = 'cancelled'): void {
    const queue = this.queues.get(runId);
    if (queue) {
      // Copy because settle() mutates the queue.
      for (const queued of [...queue]) this.settle(queued.questionId, { status: 'cancelled', reason });
    }
    this.wakeWaiters(runId);
  }

  private settle(questionId: string, outcome: SubagentQuestionOutcome): void {
    const queued = this.byQuestionId.get(questionId);
    if (!queued || queued.settled) return;
    queued.settled = true;
    queued.abortCleanup?.();
    this.byQuestionId.delete(questionId);
    const queue = this.queues.get(queued.runId);
    if (queue) {
      const idx = queue.findIndex((item) => item.questionId === questionId);
      if (idx >= 0) queue.splice(idx, 1);
      if (queue.length === 0) this.queues.delete(queued.runId);
    }
    queued.resolve(outcome);
  }

  private wakeWaiters(runId: UUID): void {
    const list = this.waiters.get(runId);
    if (!list || list.length === 0) return;
    // Wake all waiters; each re-checks the queue and re-registers if still empty.
    for (const waiter of [...list]) waiter();
  }

  private toPending(queued: QueuedQuestion): PendingSubagentQuestion {
    return {
      runId: queued.runId,
      subagentId: queued.subagentId,
      questionId: queued.questionId,
      depth: queued.depth,
      question: queued.question,
      context: queued.context,
    };
  }
}
