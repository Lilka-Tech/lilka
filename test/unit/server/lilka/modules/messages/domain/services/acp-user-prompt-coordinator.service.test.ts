import { describe, expect, it } from 'bun:test';
import { AcpUserPromptCoordinator } from '@/server/lilka/messages/domain/services/acp-user-prompt-coordinator.service';
import type { AcpUserPrompt } from '@/server/shared/types/acp-user-prompt.type';

const runId = '11111111-1111-1111-1111-111111111111' as const;

function createPrompt(requestId = `${runId}:1`): AcpUserPrompt {
  return {
    requestId,
    method: 'cursor/ask_question',
    questions: [{ id: 'q1', prompt: 'Pergunta', allowMultiple: false, options: [{ id: 'a', label: 'A' }] }],
  };
}

describe('AcpUserPromptCoordinator', () => {
  it('waits for a submitted response and clears pending state', async () => {
    const coordinator = new AcpUserPromptCoordinator();
    const prompt = createPrompt();
    const pending = coordinator.waitForResponse({ runId, rpcId: 1, prompt });
    expect(coordinator.hasPending(runId)).toBe(true);
    coordinator.submitResponse(runId, prompt.requestId, { outcome: 'answered', answers: [{ questionId: 'q1', selectedOptionIds: ['a'] }] });
    await expect(pending).resolves.toEqual({ outcome: 'answered', answers: [{ questionId: 'q1', selectedOptionIds: ['a'] }] });
    expect(coordinator.hasPending(runId)).toBe(false);
  });

  it('cancels pending prompts when abort signal fires', async () => {
    const coordinator = new AcpUserPromptCoordinator();
    const controller = new AbortController();
    const pending = coordinator.waitForResponse({ runId, rpcId: 2, prompt: createPrompt(`${runId}:2`), abortSignal: controller.signal });
    controller.abort();
    await expect(pending).resolves.toEqual({ outcome: 'cancelled' });
    expect(coordinator.hasPending(runId)).toBe(false);
  });
});
