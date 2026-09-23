import { describe, expect, it } from 'bun:test';
import { ConversationContextHookService } from '@/server/lilka/messages/domain/services/conversation-context-hook.service';

const input = { projectId: 'p1', agentId: 'a1', conversationId: 'c1', cwd: '/repo', prompt: 'hello' };
const plan = { revision: 7, instructions: 'secure:instructions', turnContext: 'secure:memory', context: { sections: ['history', 'knowledge'], tokens: 20 } };

describe('conversation context Hook cutover', () => {
  it('captures one immutable plan with memory, knowledge, and instructions', async () => {
    let executions = 0;
    const result = await new ConversationContextHookService({
      execute: async () => {
        executions += 1;
        return plan;
      },
    }).capture(input);
    expect(result).toEqual(plan);
    expect(executions).toBe(1);
    expect(Object.isFrozen(result)).toBe(true);
  });
  it('preserves the captured compression result', async () => {
    const result = await new ConversationContextHookService({ execute: async () => ({ ...plan, context: { sections: ['summary'], tokens: 4 } }) }).capture(
      input,
    );
    expect(result.context?.sections).toEqual(['summary']);
  });
  it('captures reload output as a new revision', async () => {
    const service = new ConversationContextHookService({ execute: async () => ({ ...plan, revision: 8, instructions: 'secure:reloaded' }) });
    expect(await service.capture(input)).toMatchObject({ revision: 8, instructions: 'secure:reloaded' });
  });
  it('preserves an explicit context error', async () => {
    const service = new ConversationContextHookService({
      execute: async () => {
        throw new Error('HOOK_CONTEXT_SOURCE_FAILED');
      },
    });
    await expect(service.capture(input)).rejects.toThrow('HOOK_CONTEXT_SOURCE_FAILED');
  });
  it('cancels before plan execution', async () => {
    const controller = new AbortController();
    controller.abort();
    let called = false;
    await expect(
      new ConversationContextHookService({
        execute: async () => {
          called = true;
          return plan;
        },
      }).capture({ ...input, signal: controller.signal }),
    ).rejects.toThrow('HOOK_CONTEXT_CANCELLED');
    expect(called).toBe(false);
  });
  it('cancels after resolution without publishing a plan', async () => {
    const controller = new AbortController();
    const service = new ConversationContextHookService({
      execute: async () => {
        controller.abort();
        return plan;
      },
    });
    await expect(service.capture({ ...input, signal: controller.signal })).rejects.toThrow('HOOK_CONTEXT_CANCELLED');
  });
  it('uses an empty Hook plan when no context Actions are configured', async () => {
    expect(await new ConversationContextHookService().capture(input)).toEqual({ revision: 0, instructions: null, turnContext: null, context: null });
  });
  it('prevents mutation of the captured context sections', async () => {
    const result = await new ConversationContextHookService({ execute: async () => plan }).capture(input);
    expect(Object.isFrozen(result.context?.sections)).toBe(true);
  });
});
