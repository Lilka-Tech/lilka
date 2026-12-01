import { describe, expect, it } from 'bun:test';
import type { ConversationContract } from '@/server/lilka/messages/domain/contracts/conversation.contract';
import { SubagentDialogueCoordinator } from '@/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service';
import { SubagentMessageDispatcherService } from '@/server/lilka/messages/domain/services/subagent-message-dispatcher.service';
import type { GenerateConversationStreamUseCase } from '@/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case';
import type { UUID } from '@/server/shared/types/uuid';

const logger = {
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
} as never;

function makeConversations(
  records: Record<
    string,
    {
      title?: string | null;
      parentConversationId?: string | null;
      targetId?: string | null;
      projectId?: string | null;
    }
  >,
) {
  return {
    queryById: async (id: UUID) => {
      const record = records[id];
      if (!record) throw new Error(`not found: ${id}`);
      return { id, ...record } as never;
    },
  } as unknown as ConversationContract;
}

/** A fake generate use case: records the input and yields nothing, returning a fixed reply text. */
function makeGenerate(onExecute?: (input: Record<string, unknown>) => void, reply = 'child answer') {
  return {
    execute: (input: Record<string, unknown>) => {
      onExecute?.(input);
      // Hand-rolled async iterator that produces no chunks and returns the reply as its value.
      let done = false;
      return {
        next: async () => {
          if (done) return { done: true, value: reply };
          done = true;
          return { done: true, value: reply };
        },
        return: async () => ({ done: true, value: reply }),
        throw: async (error: unknown) => {
          throw error;
        },
        [Symbol.asyncIterator]() {
          return this;
        },
      };
    },
  } as unknown as GenerateConversationStreamUseCase;
}

/** A fake ModuleRef; the dispatcher resolves the generation use case lazily, but unit tests pass an
 * explicit generation override so this never needs to resolve anything. */
function makeModuleRef() {
  return {
    get: () => {
      throw new Error('moduleRef.get should not be called when a generation override is provided');
    },
  } as never;
}

describe('SubagentMessageDispatcherService', () => {
  it('runs a turn on the child when it is a direct child of the caller and returns the reply', async () => {
    let captured: Record<string, unknown> | undefined;
    const conversations = makeConversations({
      'parent-1': { title: 'Parent chat', targetId: 'parent-agent' },
      'child-1': {
        parentConversationId: 'parent-1',
        targetId: 'agent-9',
        projectId: 'proj-1',
      },
    });
    const generate = makeGenerate((input) => {
      captured = input;
    });
    const service = new SubagentMessageDispatcherService(logger, conversations, makeModuleRef(), undefined, generate);

    const result = await service.dispatch({
      callerConversationId: 'parent-1' as UUID,
      subagentId: 'child-1' as UUID,
      message: 'please investigate',
    });

    expect(result).toEqual({
      text: 'child answer',
      conversationMessage: {
        sourceConversationId: 'parent-1',
        sourceConversationTitle: 'Parent chat',
        targetConversationId: 'child-1',
        targetConversationTitle: 'child-1',
        message: 'please investigate',
      },
    });
    expect(captured?.conversationMessage).toEqual(result.conversationMessage);
    expect(captured).toMatchObject({
      conversationId: 'child-1',
      agentId: 'agent-9',
      userPrompt: 'please investigate',
      projectId: 'proj-1',
    });
  });

  it('rejects when the target is not a child of the caller conversation', async () => {
    const conversations = makeConversations({
      'child-of-other': {
        parentConversationId: 'some-other-parent',
        targetId: 'agent-9',
      },
    });
    let executed = false;
    const generate = makeGenerate(() => {
      executed = true;
    });
    const service = new SubagentMessageDispatcherService(logger, conversations, makeModuleRef(), undefined, generate);

    await expect(
      service.dispatch({
        callerConversationId: 'parent-1' as UUID,
        subagentId: 'child-of-other' as UUID,
        message: 'hi',
      }),
    ).rejects.toThrow(/not a child of the current conversation/);
    expect(executed).toBe(false);
  });

  it('rejects a root conversation (no parent) addressed as a subagent', async () => {
    const conversations = makeConversations({
      root: { parentConversationId: null, targetId: 'agent-9' },
    });
    const service = new SubagentMessageDispatcherService(logger, conversations, makeModuleRef(), undefined, makeGenerate());
    await expect(
      service.dispatch({
        callerConversationId: 'parent-1' as UUID,
        subagentId: 'root' as UUID,
        message: 'hi',
      }),
    ).rejects.toThrow(/not a child of the current conversation/);
  });

  it('rejects an empty message', async () => {
    const conversations = makeConversations({
      'parent-1': { title: 'Parent chat', targetId: 'parent-agent' },
      'child-1': { parentConversationId: 'parent-1', targetId: 'agent-9' },
    });
    const service = new SubagentMessageDispatcherService(logger, conversations, makeModuleRef(), undefined, makeGenerate());
    await expect(
      service.dispatch({
        callerConversationId: 'parent-1' as UUID,
        subagentId: 'child-1' as UUID,
        message: '   ',
      }),
    ).rejects.toThrow(/non-empty "message"/);
  });
});

describe('SubagentMessageDispatcherService.askParentFromChild (child-side ask_parent)', () => {
  it('returns null when the asking conversation has no parent (root)', async () => {
    const conversations = makeConversations({
      root: { parentConversationId: null, targetId: 'agent-9' },
    });
    const coordinator = new SubagentDialogueCoordinator();
    const service = new SubagentMessageDispatcherService(logger, conversations, makeModuleRef(), coordinator, makeGenerate());
    const result = await service.askParentFromChild({
      childConversationId: 'root' as UUID,
      question: 'should I proceed?',
    });
    expect(result).toBeNull();
  });

  it("routes the question to the parent conversation and resolves with the parent's answer", async () => {
    const conversations = makeConversations({
      'parent-1': { title: 'Parent chat', targetId: 'parent-agent' },
      'child-1': { parentConversationId: 'parent-1', targetId: 'agent-9' },
    });
    const coordinator = new SubagentDialogueCoordinator();
    // Idle-parent starter: answer the pending question as the parent would.
    coordinator.setIdleParentStarter((parentConversationId) => {
      const pending = coordinator.peekNext(parentConversationId);
      if (pending) coordinator.submitAnswer(pending.questionId, 'yes, proceed');
    });
    const service = new SubagentMessageDispatcherService(logger, conversations, makeModuleRef(), coordinator, makeGenerate());
    const result = await service.askParentFromChild({
      childConversationId: 'child-1' as UUID,
      question: 'should I proceed?',
      context: 'I finished step 1.',
    });
    expect(result).toEqual({ answer: 'yes, proceed' });
  });

  it('degrades gracefully when the parent is busy mid-turn (draining)', async () => {
    const conversations = makeConversations({
      'parent-1': { title: 'Parent chat', targetId: 'parent-agent' },
      'child-1': { parentConversationId: 'parent-1', targetId: 'agent-9' },
    });
    const coordinator = new SubagentDialogueCoordinator();
    coordinator.beginDrain('parent-1' as UUID);
    let starterCalled = false;
    coordinator.setIdleParentStarter(() => {
      starterCalled = true;
    });
    const service = new SubagentMessageDispatcherService(logger, conversations, makeModuleRef(), coordinator, makeGenerate());
    const result = await service.askParentFromChild({
      childConversationId: 'child-1' as UUID,
      question: 'should I proceed?',
    });
    expect(result).toEqual({ answer: 'Proceed using your best judgement.' });
    expect(starterCalled).toBe(false);
  });

  it('marks the parent as draining during a message_subagent child turn, then clears it', async () => {
    const conversations = makeConversations({
      'parent-1': { title: 'Parent chat', targetId: 'parent-agent' },
      'child-1': {
        parentConversationId: 'parent-1',
        targetId: 'agent-9',
        projectId: 'proj-1',
      },
    });
    const coordinator = new SubagentDialogueCoordinator();
    let drainingDuringTurn: boolean | undefined;
    const generate = makeGenerate(() => {
      drainingDuringTurn = coordinator.isDraining('parent-1' as UUID);
    });
    const service = new SubagentMessageDispatcherService(logger, conversations, makeModuleRef(), coordinator, generate);
    await service.dispatch({
      callerConversationId: 'parent-1' as UUID,
      subagentId: 'child-1' as UUID,
      message: 'go',
    });
    expect(drainingDuringTurn).toBe(true);
    // Cleared after the turn so a later idle ask_parent can start a parent turn.
    expect(coordinator.isDraining('parent-1' as UUID)).toBe(false);
  });
});
