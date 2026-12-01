import { randomUUID } from 'node:crypto';
import { Injectable, type OnModuleDestroy, type OnModuleInit, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { DialogueScopeRetention } from '@/server/shared/helpers/http/stream-resource-budget';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { dialogueStorageUsage, ensureDialogueStorageBudget, isDialogueStorageQuotaError } from './dialogue-storage-budget';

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
  ready: boolean;
  releaseRetention?: () => void;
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
// A data root belongs to one backend. This connection-local boot gate is not a multi-process ownership fence.
const dialogueBootGates = new WeakMap<DataSource, { connection: unknown; ready: Promise<void> }>();

@Injectable()
export class SubagentDialogueCoordinator implements OnModuleInit, OnModuleDestroy {
  constructor(@Optional() @InjectDataSource() private readonly db?: DataSource) {}
  async onModuleInit(): Promise<void> {
    await this.ensureBootRecovery();
  }

  private ensureBootRecovery(): Promise<void> {
    if (!this.db) return Promise.resolve();
    const db = this.db;
    if (!db.isInitialized) return Promise.reject(new Error('SUBAGENT_DIALOGUE_DATABASE_NOT_INITIALIZED'));
    const connection = 'databaseConnection' in db.driver ? db.driver.databaseConnection : undefined;
    if (!connection) return Promise.reject(new Error('SUBAGENT_DIALOGUE_SQLITE_CONNECTION_REQUIRED'));
    const previous = dialogueBootGates.get(db);
    if (previous?.connection === connection) return previous.ready;
    // Cache before entering the async transaction: no new question may reach SQLite before this sweep.
    const ready = Promise.resolve().then(() =>
      runSerializedTransaction(db, async (manager) => {
        await manager.query('CREATE TABLE IF NOT EXISTS subagent_dialogue_context_budget(runId TEXT PRIMARY KEY,bytes INTEGER NOT NULL)');
        await ensureDialogueStorageBudget(manager);
        // Fixed control outcome fits the 128-byte reservation accepted with every question.
        await manager.query("UPDATE subagent_dialogue_record SET state='cancelled',outcome=? WHERE state='pending' AND outcome IS NULL", [
          JSON.stringify({ status: 'cancelled', reason: 'interrupted_restart' }),
        ]);
      }),
    );
    dialogueBootGates.set(db, { connection, ready });
    return ready;
  }

  async storageDiagnostics() {
    if (!this.db) return { status: 'unavailable' as const, reason: 'dialogue-database-unavailable' };
    try {
      await this.ensureBootRecovery();
      const row = await dialogueStorageUsage(this.db.manager);
      return row
        ? {
            status: 'available' as const,
            logicalBytes: row.usedBytes,
            logicalRows: row.usedRows,
            maxLogicalBytes: row.maxBytes,
            maxLogicalRows: row.maxRows,
            physicalFileQuota: false,
          }
        : { status: 'unavailable' as const, reason: 'dialogue-storage-not-initialized' };
    } catch {
      return { status: 'unavailable' as const, reason: 'dialogue-storage-counter-read-failed' };
    }
  }

  private destroyed = false;
  private readonly retainedScopes = new Map<
    UUID,
    { retention: DialogueScopeRetention; pending: Set<Promise<void>>; closing: boolean; contexts: number; reads: number; users: number; answerBytes: number }
  >();
  private scope(runId: UUID) {
    if (this.destroyed) throw new Error('SUBAGENT_DIALOGUE_SHUTDOWN');
    let scope = this.retainedScopes.get(runId);
    if (scope?.closing) throw new Error('SUBAGENT_DIALOGUE_SCOPE_CLOSING');
    if (!scope) {
      scope = { retention: new DialogueScopeRetention(), pending: new Set(), closing: false, contexts: 0, reads: 0, users: 0, answerBytes: 0 };
      this.retainedScopes.set(runId, scope);
    }
    return scope;
  }
  beginContextUse(runId: UUID): () => void {
    const existing = this.retainedScopes.has(runId);
    const scope = this.scope(runId);
    let release: () => void;
    try {
      release = scope.retention.retain(128);
    } catch (error) {
      if (!existing) {
        scope.retention.close();
        this.retainedScopes.delete(runId);
      }
      throw error;
    }
    scope.users++;
    let active = true;
    return () => {
      if (active) {
        active = false;
        scope.users--;
        release();
        this.releaseClosedScope(runId);
      }
    };
  }
  retainAnswerFragment(runId: UUID, text: string): void {
    const scope = this.scope(runId);
    const bytes = Buffer.byteLength(text);
    if (bytes > this.dialogueLimits.bytes - scope.answerBytes) throw new Error('SUBAGENT_DIALOGUE_BUDGET_EXCEEDED');
    scope.retention.retain(bytes * 2 + 64);
    scope.answerBytes += bytes;
  }
  private releaseClosedScope(runId: UUID) {
    const scope = this.retainedScopes.get(runId);
    if (!scope?.closing || scope.pending.size || scope.users) return;
    scope.retention.close();
    this.retainedScopes.delete(runId);
  }
  async onModuleDestroy(): Promise<void> {
    this.destroyed = true;
    for (const runId of [...this.retainedScopes.keys()]) this.cancelAll(runId, 'shutdown');
    await Promise.allSettled([...this.persistence.values(), ...[...this.retainedScopes.values()].flatMap((scope) => [...scope.pending])]);
  }
  private persistence = new Map<UUID, Promise<void>>();
  private persist(question: PendingSubagentQuestion, outcome?: SubagentQuestionOutcome): Promise<void> {
    if (!this.db) return Promise.resolve();
    const previous = this.persistence.get(question.runId) ?? Promise.resolve();
    const next = previous
      .catch(() => {})
      .then(() => this.ensureBootRecovery())
      .then(() =>
        runSerializedTransaction(this.db!, async (manager) => {
          await manager.query(
            'CREATE TABLE IF NOT EXISTS subagent_dialogue_record (questionId TEXT PRIMARY KEY,runId TEXT NOT NULL,subagentId TEXT NOT NULL,state TEXT NOT NULL,payload TEXT NOT NULL,outcome TEXT)',
          );
          await manager.query('CREATE INDEX IF NOT EXISTS IDX_subagent_dialogue_run ON subagent_dialogue_record(runId)');
          await manager.query('CREATE TABLE IF NOT EXISTS subagent_dialogue_context_budget(runId TEXT PRIMARY KEY,bytes INTEGER NOT NULL)');
          await ensureDialogueStorageBudget(manager);
          const serializedQuestion = JSON.stringify(question);
          const serializedOutcome = outcome ? JSON.stringify(outcome) : null;
          const [identity] = await manager.query(
            'SELECT runId,subagentId,payload=? AS samePayload,outcome IS NOT NULL AS settled,outcome=? AS sameOutcome FROM subagent_dialogue_record WHERE questionId=?',
            [serializedQuestion, serializedOutcome, question.questionId],
          );
          if (identity && (identity.runId !== question.runId || identity.subagentId !== question.subagentId || !identity.samePayload))
            throw new Error('SUBAGENT_DIALOGUE_DUPLICATE_QUESTION');
          if (identity?.settled) {
            if (outcome && identity.sameOutcome) return;
            throw new Error('SUBAGENT_DIALOGUE_ALREADY_SETTLED');
          }
          if (identity && !outcome) throw new Error('SUBAGENT_DIALOGUE_DUPLICATE_QUESTION');
          const [usage] = await manager.query(
            `SELECT COUNT(*) AS questions,
            COALESCE(SUM(CASE WHEN json_valid(payload) THEN
              length(CAST(COALESCE(json_extract(payload,'$.question'),'') AS BLOB))+
              length(CAST(COALESCE(json_extract(payload,'$.context'),'') AS BLOB))+
              MAX(128,length(CAST(COALESCE(outcome,'') AS BLOB)))
              ELSE ? END),0) AS bytes
            FROM subagent_dialogue_record WHERE runId=? AND questionId<>?`,
            [this.dialogueLimits.bytes + 1, question.runId, question.questionId],
          );
          const nextBytes =
            Buffer.byteLength(question.question) +
            Buffer.byteLength(question.context ?? '') +
            Math.max(128, serializedOutcome ? Buffer.byteLength(serializedOutcome) : 0);
          // A reserved terminal control must still fit when legacy data already exceeds today's per-run limits.
          const reservedControl = Boolean(identity && outcome && outcome.status !== 'answered' && Buffer.byteLength(serializedOutcome ?? '') <= 128);
          if (!reservedControl && ((!identity && usage.questions >= this.dialogueLimits.questions) || nextBytes > this.dialogueLimits.bytes - usage.bytes))
            throw new Error('SUBAGENT_DIALOGUE_BUDGET_EXCEEDED');
          await manager.query(
            'INSERT INTO subagent_dialogue_record(questionId,runId,subagentId,state,payload,outcome) VALUES (?,?,?,?,?,?) ON CONFLICT(questionId) DO UPDATE SET state=excluded.state,outcome=excluded.outcome',
            [question.questionId, question.runId, question.subagentId, outcome?.status ?? 'pending', serializedQuestion, serializedOutcome],
          );
        }),
      );
    this.persistence.set(question.runId, next);
    const scope = this.retainedScopes.get(question.runId);
    scope?.pending.add(next);
    void next
      .finally(() => {
        scope?.pending.delete(next);
        queueMicrotask(() => this.releaseClosedScope(question.runId));
      })
      .catch(() => {});
    void next
      .finally(() => {
        if (this.persistence.get(question.runId) === next) this.persistence.delete(question.runId);
      })
      .catch(() => {});
    return next;
  }
  async flushDialogue(runId: UUID): Promise<void> {
    await this.persistence.get(runId);
  }
  /** Recovery exposes references/outcomes; it never dispatches old pending questions automatically. */
  async readDurableDialogue(runId: UUID): Promise<Array<{ question: PendingSubagentQuestion; outcome: SubagentQuestionOutcome | null }>> {
    if (!this.db) return [];
    await this.ensureBootRecovery();
    await this.flushDialogue(runId);
    const exists = await this.db.query("SELECT name FROM sqlite_master WHERE type='table' AND name='subagent_dialogue_record'");
    if (!exists.length) return [];
    const [usage] = await this.db.query(
      `SELECT COUNT(*) AS rows,COALESCE(SUM(length(CAST(payload AS BLOB))+length(CAST(COALESCE(outcome,'') AS BLOB))),0) AS bytes, COALESCE(SUM(CASE WHEN json_valid(payload) THEN length(CAST(COALESCE(json_extract(payload,'$.question'),'') AS BLOB))+length(CAST(COALESCE(json_extract(payload,'$.context'),'') AS BLOB))+MAX(128,length(CAST(COALESCE(outcome,'') AS BLOB))) ELSE ? END),0) AS semanticBytes FROM subagent_dialogue_record WHERE runId=?`,
      [this.dialogueLimits.bytes + 1, runId],
    );
    if (usage.rows > this.dialogueLimits.questions || usage.semanticBytes > this.dialogueLimits.bytes) throw new Error('SUBAGENT_DIALOGUE_BUDGET_EXCEEDED');
    const scope = this.scope(runId);
    let release: () => void;
    try {
      release = scope.retention.retain(usage.bytes * 2 + usage.rows * 256);
    } catch (error) {
      if (!scope.pending.size && !scope.contexts && !scope.reads && !scope.users && !this.budgets.has(runId)) {
        scope.retention.close();
        this.retainedScopes.delete(runId);
      }
      throw error;
    }
    scope.reads++;
    const db = this.db;
    const operation = Promise.resolve().then(async () => {
      const rows = await db.query('SELECT payload,outcome FROM subagent_dialogue_record WHERE runId=? ORDER BY rowid LIMIT 128', [runId]);
      if (this.destroyed || scope.closing) throw new Error('SUBAGENT_DIALOGUE_SCOPE_CLOSING');
      return rows.map((row: { payload: string; outcome?: string }) => ({
        question: JSON.parse(row.payload),
        outcome: row.outcome ? JSON.parse(row.outcome) : null,
      }));
    });
    const settled = operation.then(
      () => {},
      () => {},
    );
    scope.pending.add(settled);
    try {
      return await operation;
    } catch (error) {
      release();
      scope.reads--;
      if (scope.pending.size === 1 && !scope.contexts && !scope.reads && !scope.users && !this.budgets.has(runId)) scope.closing = true;
      throw error;
    } finally {
      scope.pending.delete(settled);
      this.releaseClosedScope(runId);
    }
  }

  readonly dialogueLimits = { questions: 128, bytes: 1024 * 1024, contextBytes: 1024 * 1024 };
  private readonly reconstructed = new Map<UUID, number>();
  async consumeContext(runId: UUID, parts: readonly string[]): Promise<number> {
    const bytes = parts.reduce((sum, part) => sum + Buffer.byteLength(part), 0);
    const used = this.reconstructed.get(runId) ?? 0;
    if (bytes > this.dialogueLimits.contextBytes - used) throw new Error('SUBAGENT_DIALOGUE_CONTEXT_BUDGET_EXCEEDED');
    const scope = this.scope(runId);
    let releaseContext: () => void;
    try {
      releaseContext = scope.retention.retain(bytes * 2 + parts.length * 32 + 256);
    } catch (error) {
      if (!scope.pending.size && !scope.contexts && !scope.reads && !scope.users && !this.budgets.has(runId) && !this.reconstructed.has(runId)) {
        scope.retention.close();
        this.retainedScopes.delete(runId);
      }
      throw error;
    }
    scope.contexts++;
    this.reconstructed.set(runId, used + bytes);
    try {
      if (this.db) {
        const db = this.db;
        const operation = Promise.resolve().then(async () => {
          await this.ensureBootRecovery();
          return runSerializedTransaction(db, async (manager) => {
            if (this.destroyed || scope.closing) throw new Error('SUBAGENT_DIALOGUE_SCOPE_CLOSING');
            await manager.query('CREATE TABLE IF NOT EXISTS subagent_dialogue_context_budget(runId TEXT PRIMARY KEY,bytes INTEGER NOT NULL)');
            await manager.query(
              'CREATE TABLE IF NOT EXISTS subagent_dialogue_record (questionId TEXT PRIMARY KEY,runId TEXT NOT NULL,subagentId TEXT NOT NULL,state TEXT NOT NULL,payload TEXT NOT NULL,outcome TEXT)',
            );
            await ensureDialogueStorageBudget(manager);
            const [row] = await manager.query('SELECT bytes FROM subagent_dialogue_context_budget WHERE runId=?', [runId]);
            const current = row?.bytes ?? 0;
            if (bytes > this.dialogueLimits.contextBytes - current) throw new Error('SUBAGENT_DIALOGUE_CONTEXT_BUDGET_EXCEEDED');
            await manager.query(
              'INSERT INTO subagent_dialogue_context_budget(runId,bytes) VALUES (?,?) ON CONFLICT(runId) DO UPDATE SET bytes=excluded.bytes',
              [runId, current + bytes],
            );
          });
        });
        scope.pending.add(operation);
        try {
          await operation;
          if (this.destroyed || scope.closing) throw new Error('SUBAGENT_DIALOGUE_SCOPE_CLOSING');
        } finally {
          scope.pending.delete(operation);
          this.releaseClosedScope(runId);
        }
      }
      return bytes;
    } catch (error) {
      releaseContext();
      scope.contexts--;
      if (!scope.closing) {
        const remaining = Math.max(0, (this.reconstructed.get(runId) ?? 0) - bytes);
        if (remaining || scope.contexts) this.reconstructed.set(runId, remaining);
        else this.reconstructed.delete(runId);
      }
      if (!this.budgets.has(runId) && !this.reconstructed.has(runId) && !scope.contexts && !scope.reads && !scope.users) {
        scope.closing = true;
        this.releaseClosedScope(runId);
      }
      throw error;
    }
  }
  private readonly budgets = new Map<UUID, { questions: number; bytes: number }>();
  dialogueUsage(runId: UUID) {
    return { ...(this.budgets.get(runId) ?? { questions: 0, bytes: 0 }) };
  }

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
      if (this.db)
        void this.flushDialogue(input.parentConversationId)
          .then(() => {
            if (this.peekNext(input.parentConversationId) && !this.isDraining(input.parentConversationId)) this.idleParentStarter?.(input.parentConversationId);
          })
          .catch(() => {});
      else this.idleParentStarter?.(input.parentConversationId);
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
    if (
      [input.questionId, input.runId, input.subagentId].some((id) => !id || Buffer.byteLength(id) > 256) ||
      !Number.isSafeInteger(input.depth) ||
      input.depth < 0 ||
      input.depth > 32
    )
      throw new Error('SUBAGENT_DIALOGUE_IDENTITY_INVALID');
    if (this.byQuestionId.has(questionId)) throw new Error('SUBAGENT_DIALOGUE_DUPLICATE_QUESTION');
    if (input.abortSignal?.aborted) return { questionId, promise: Promise.resolve({ status: 'cancelled', reason: 'aborted' }) };
    const budget = this.budgets.get(input.runId) ?? { questions: 0, bytes: 0 };
    const bytes = Buffer.byteLength(input.question) + Buffer.byteLength(input.context ?? '');
    if (budget.questions >= this.dialogueLimits.questions || bytes > this.dialogueLimits.bytes - budget.bytes)
      throw new Error('SUBAGENT_DIALOGUE_BUDGET_EXCEEDED');
    const scope = this.scope(input.runId);
    let releaseRetention: () => void;
    try {
      releaseRetention = scope.retention.question(bytes * 2 + Buffer.byteLength(input.questionId + input.runId + input.subagentId) * 2 + 512 + 128 * 2);
    } catch (error) {
      if (!scope.pending.size && !scope.reads && !scope.users && !scope.contexts && !this.budgets.has(input.runId) && !this.reconstructed.has(input.runId)) {
        scope.retention.close();
        this.retainedScopes.delete(input.runId);
      }
      throw error;
    }
    this.budgets.set(input.runId, { questions: budget.questions + 1, bytes: budget.bytes + bytes });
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
      ready: !this.db,
      releaseRetention,
    };

    this.byQuestionId.set(questionId, queued);
    const queue = this.queues.get(input.runId) ?? [];
    queue.push(queued);
    this.queues.set(input.runId, queue);
    if (this.db) {
      void this.persist(this.toPending(queued))
        .then(() => {
          if (!queued.settled) {
            queued.ready = true;
            this.wakeWaiters(input.runId);
          }
        })
        .catch((error: unknown) =>
          this.settle(
            questionId,
            {
              status: 'error',
              error: isDialogueStorageQuotaError(error)
                ? 'SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED'
                : error instanceof Error && error.message.startsWith('SUBAGENT_DIALOGUE_')
                  ? error.message
                  : 'SUBAGENT_DIALOGUE_PERSISTENCE_FAILED',
            },
            false,
          ),
        );
    }

    if (input.abortSignal) {
      const onAbort = () => this.settle(questionId, { status: 'cancelled', reason: 'aborted' });
      if (input.abortSignal.aborted) {
        onAbort();
      } else {
        input.abortSignal.addEventListener('abort', onAbort, { once: true });
        queued.abortCleanup = () => input.abortSignal?.removeEventListener('abort', onAbort);
      }
    }

    if (!this.db) this.wakeWaiters(input.runId);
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
    return head.ready ? this.toPending(head) : null;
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
    const queued = this.byQuestionId.get(questionId);
    if (!queued) return;
    const budget = this.budgets.get(queued.runId)!;
    const bytes = Buffer.byteLength(answer);
    if (bytes > this.dialogueLimits.bytes - budget.bytes) {
      this.settle(questionId, { status: 'error', error: 'SUBAGENT_DIALOGUE_BUDGET_EXCEEDED' });
      return;
    }
    budget.bytes += bytes;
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
    this.budgets.delete(runId);
    this.reconstructed.delete(runId);
    this.wakeWaiters(runId);
    const scope = this.retainedScopes.get(runId);
    if (scope) {
      scope.closing = true;
      this.releaseClosedScope(runId);
    }
  }

  private settle(questionId: string, initialOutcome: SubagentQuestionOutcome, persistOutcome = true): void {
    let outcome = initialOutcome;
    const queued = this.byQuestionId.get(questionId);
    if (!queued || queued.settled) return;
    if (outcome.status !== 'answered') {
      const bytes = Math.max(128, Buffer.byteLength(outcome.status === 'error' ? outcome.error : (outcome.reason ?? '')) + 64);
      const budget = this.budgets.get(queued.runId);
      if (bytes > this.dialogueLimits.bytes - (budget?.bytes ?? 0)) outcome = { status: 'error', error: 'SUBAGENT_DIALOGUE_BUDGET_EXCEEDED' };
      else if (budget) budget.bytes += bytes;
    }
    if (persistOutcome) {
      try {
        this.retainedScopes.get(queued.runId)?.retention.retain(Math.max(0, Buffer.byteLength(JSON.stringify(outcome)) - 128) * 2);
      } catch {
        outcome = { status: 'error', error: 'SUBAGENT_DIALOGUE_BUDGET_EXCEEDED' };
      }
    } else {
      queued.releaseRetention?.();
      if (this.budgets.get(queued.runId)?.questions === 1 && !this.reconstructed.has(queued.runId) && !this.retainedScopes.get(queued.runId)?.reads) {
        this.budgets.delete(queued.runId);
        const scope = this.retainedScopes.get(queued.runId);
        if (scope) {
          scope.closing = true;
          queueMicrotask(() => this.releaseClosedScope(queued.runId));
        }
      }
    }
    queued.settled = true;
    queued.abortCleanup?.();
    this.byQuestionId.delete(questionId);
    const queue = this.queues.get(queued.runId);
    if (queue) {
      const idx = queue.findIndex((item) => item.questionId === questionId);
      if (idx >= 0) queue.splice(idx, 1);
      if (queue.length === 0) this.queues.delete(queued.runId);
    }
    if (this.db && persistOutcome)
      void this.persist(this.toPending(queued), outcome)
        .then(() => queued.resolve(outcome))
        .catch((error: unknown) =>
          queued.resolve({
            status: 'error',
            error: isDialogueStorageQuotaError(error)
              ? 'SUBAGENT_DIALOGUE_STORAGE_QUOTA_EXCEEDED'
              : error instanceof Error && error.message.startsWith('SUBAGENT_DIALOGUE_')
                ? error.message
                : 'SUBAGENT_DIALOGUE_PERSISTENCE_FAILED',
          }),
        );
    else queued.resolve(outcome);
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
