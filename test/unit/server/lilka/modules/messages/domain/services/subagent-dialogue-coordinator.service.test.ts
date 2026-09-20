import { describe, expect, it } from 'bun:test';
import { SubagentDialogueCoordinator } from '@/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service';
import type { UUID } from '@/server/shared/types/uuid';

const runId = '22222222-2222-2222-2222-222222222222' as UUID;

function enqueue(coordinator: SubagentDialogueCoordinator, subagentId: string, question: string, abortSignal?: AbortSignal) {
  return coordinator.enqueueQuestion({ runId, subagentId, depth: 1, question, abortSignal });
}

describe('SubagentDialogueCoordinator', () => {
  it('resolves a question when the parent submits an answer', async () => {
    const coordinator = new SubagentDialogueCoordinator();
    const { questionId, promise } = enqueue(coordinator, 'w1', 'Which framework?');

    expect(coordinator.hasPending(runId)).toBe(true);
    expect(coordinator.pendingCount(runId)).toBe(1);

    const peeked = coordinator.peekNext(runId);
    expect(peeked?.questionId).toBe(questionId);
    expect(peeked?.question).toBe('Which framework?');

    coordinator.submitAnswer(questionId, 'Use NestJS.');

    await expect(promise).resolves.toEqual({ status: 'answered', answer: 'Use NestJS.' });
    expect(coordinator.hasPending(runId)).toBe(false);
    expect(coordinator.pendingCount(runId)).toBe(0);
  });

  it('serves questions in FIFO order across concurrent workers', async () => {
    const coordinator = new SubagentDialogueCoordinator();
    const q1 = enqueue(coordinator, 'w1', 'Q1');
    const q2 = enqueue(coordinator, 'w2', 'Q2');
    const q3 = enqueue(coordinator, 'w3', 'Q3');

    expect(coordinator.pendingCount(runId)).toBe(3);

    // Parent loop drains one at a time; peek always returns the head.
    expect(coordinator.peekNext(runId)?.question).toBe('Q1');
    coordinator.submitAnswer(q1.questionId, 'A1');
    await expect(q1.promise).resolves.toEqual({ status: 'answered', answer: 'A1' });

    expect(coordinator.peekNext(runId)?.question).toBe('Q2');
    coordinator.submitAnswer(q2.questionId, 'A2');
    await expect(q2.promise).resolves.toEqual({ status: 'answered', answer: 'A2' });

    expect(coordinator.peekNext(runId)?.question).toBe('Q3');
    coordinator.submitAnswer(q3.questionId, 'A3');
    await expect(q3.promise).resolves.toEqual({ status: 'answered', answer: 'A3' });

    expect(coordinator.hasPending(runId)).toBe(false);
  });

  it('cancels all pending questions on cancelAll (parent generation cancelled)', async () => {
    const coordinator = new SubagentDialogueCoordinator();
    const q1 = enqueue(coordinator, 'w1', 'Q1');
    const q2 = enqueue(coordinator, 'w2', 'Q2');

    coordinator.cancelAll(runId, 'cancelled');

    await expect(q1.promise).resolves.toEqual({ status: 'cancelled', reason: 'cancelled' });
    await expect(q2.promise).resolves.toEqual({ status: 'cancelled', reason: 'cancelled' });
    expect(coordinator.hasPending(runId)).toBe(false);
  });

  it('cancels a single question when its abort signal fires', async () => {
    const coordinator = new SubagentDialogueCoordinator();
    const controller = new AbortController();
    const { promise } = enqueue(coordinator, 'w1', 'Q1', controller.signal);

    controller.abort();

    await expect(promise).resolves.toEqual({ status: 'cancelled', reason: 'aborted' });
    expect(coordinator.hasPending(runId)).toBe(false);
  });

  it('fails a question with an error outcome (parent turn errored/timed out)', async () => {
    const coordinator = new SubagentDialogueCoordinator();
    const { questionId, promise } = enqueue(coordinator, 'w1', 'Q1');

    coordinator.failQuestion(questionId, 'parent turn exceeded max steps');

    await expect(promise).resolves.toEqual({ status: 'error', error: 'parent turn exceeded max steps' });
    expect(coordinator.hasPending(runId)).toBe(false);
  });

  it('waitForNext resolves immediately when a question is already queued', async () => {
    const coordinator = new SubagentDialogueCoordinator();
    const { questionId } = enqueue(coordinator, 'w1', 'Q1');
    const next = await coordinator.waitForNext(runId);
    expect(next?.questionId).toBe(questionId);
  });

  it('waitForNext resolves when a question is enqueued later', async () => {
    const coordinator = new SubagentDialogueCoordinator();
    const nextPromise = coordinator.waitForNext(runId);
    // enqueue after the loop started waiting
    const { questionId } = enqueue(coordinator, 'w1', 'Q-late');
    const next = await nextPromise;
    expect(next?.questionId).toBe(questionId);
    expect(next?.question).toBe('Q-late');
  });

  it('waitForNext resolves null when the abort signal fires with an empty queue', async () => {
    const coordinator = new SubagentDialogueCoordinator();
    const controller = new AbortController();
    const nextPromise = coordinator.waitForNext(runId, controller.signal);
    controller.abort();
    await expect(nextPromise).resolves.toBeNull();
  });

  it('is idempotent: submitting/cancelling an already-settled question is a no-op', async () => {
    const coordinator = new SubagentDialogueCoordinator();
    const { questionId, promise } = enqueue(coordinator, 'w1', 'Q1');
    coordinator.submitAnswer(questionId, 'A1');
    // Second settle must not throw or change the outcome.
    coordinator.cancelQuestion(questionId);
    coordinator.submitAnswer(questionId, 'A2');
    await expect(promise).resolves.toEqual({ status: 'answered', answer: 'A1' });
  });
});
