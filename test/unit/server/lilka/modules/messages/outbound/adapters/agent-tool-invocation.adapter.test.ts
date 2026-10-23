import { describe, expect, it } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { AdvisorExecutorContract } from '@/server/lilka/messages/domain/contracts/advisor-executor.contract';
import type { SubagentExecutorContract } from '@/server/lilka/messages/domain/contracts/subagent-executor.contract';
import type { SubagentMessageDispatcherContract } from '@/server/lilka/messages/domain/contracts/subagent-message-dispatcher.contract';
import { AgentToolInvocationAdapter } from '@/server/lilka/messages/outbound/adapters/agent-tool-invocation.adapter';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { SubagentStreamEvent } from '@/server/shared/types/message-generation.type';

const agent = { id: 'agent-1', name: 'Parent' } as unknown as AgentEntity;
const model = { id: 'model-1' } as unknown as ModelEntity;
const userSettings = {} as unknown as UserSettingsEntity;

const advisorExecutor = {} as unknown as AdvisorExecutorContract;
const subagentExecutor = {} as unknown as SubagentExecutorContract;

async function drain(generator: AsyncGenerator<SubagentStreamEvent, { text: string }, unknown>) {
  const events: SubagentStreamEvent[] = [];
  let next = await generator.next();
  while (!next.done) {
    events.push(next.value as SubagentStreamEvent);
    next = await generator.next();
  }
  return { events, result: next.value };
}

describe('AgentToolInvocationAdapter · message_subagent', () => {
  it('routes message_subagent to the dispatcher with the caller conversation as scope and returns the reply', async () => {
    const calls: Array<{
      callerConversationId: string;
      subagentId: string;
      message: string;
    }> = [];
    const conversationMessage = {
      sourceConversationId: 'parent-conv',
      sourceConversationTitle: 'Parent',
      targetConversationId: 'child-1',
      targetConversationTitle: 'Child',
      message: 'do the thing',
    };
    const dispatcher: SubagentMessageDispatcherContract = {
      dispatch: async (input) => {
        calls.push({
          callerConversationId: input.callerConversationId,
          subagentId: input.subagentId,
          message: input.message,
        });
        return { text: 'child reply', conversationMessage };
      },
    } as SubagentMessageDispatcherContract;

    const adapter = new AgentToolInvocationAdapter(advisorExecutor, subagentExecutor, dispatcher);
    const { result } = await drain(
      adapter.invoke({
        toolName: 'message_subagent',
        input: { subagentId: 'child-1', message: 'do the thing' },
        agent,
        model,
        userSettings,
        executionContext: { conversationId: 'parent-conv' },
      }),
    );

    expect(result).toEqual({ text: 'child reply', conversationMessage });
    expect(calls).toEqual([
      {
        callerConversationId: 'parent-conv',
        subagentId: 'child-1',
        message: 'do the thing',
      },
    ]);
  });

  it('returns an error result (does not throw) when the dispatcher rejects an out-of-scope subagent', async () => {
    const dispatcher: SubagentMessageDispatcherContract = {
      dispatch: async () => {
        throw new Error('Subagent "foreign" is not a child of the current conversation and cannot be messaged from here.');
      },
    } as SubagentMessageDispatcherContract;

    const adapter = new AgentToolInvocationAdapter(advisorExecutor, subagentExecutor, dispatcher);
    const { result } = await drain(
      adapter.invoke({
        toolName: 'message_subagent',
        input: { subagentId: 'foreign', message: 'hi' },
        agent,
        model,
        userSettings,
        executionContext: { conversationId: 'parent-conv' },
      }),
    );

    expect(result.text).toContain('is not a child of the current conversation');
  });

  it('rejects when there is no caller conversation in the execution context', async () => {
    let dispatched = false;
    const dispatcher: SubagentMessageDispatcherContract = {
      dispatch: async () => {
        dispatched = true;
        return { text: 'should not run' };
      },
    } as SubagentMessageDispatcherContract;

    const adapter = new AgentToolInvocationAdapter(advisorExecutor, subagentExecutor, dispatcher);
    const { result } = await drain(
      adapter.invoke({
        toolName: 'message_subagent',
        input: { subagentId: 'child-1', message: 'hi' },
        agent,
        model,
        userSettings,
        executionContext: {},
      }),
    );

    expect(dispatched).toBe(false);
    expect(result.text).toContain('can only be used inside a conversation that owns subagents');
  });

  it('requires a non-empty subagentId and message', async () => {
    const dispatcher: SubagentMessageDispatcherContract = {
      dispatch: async () => ({ text: 'ok' }),
    } as SubagentMessageDispatcherContract;
    const adapter = new AgentToolInvocationAdapter(advisorExecutor, subagentExecutor, dispatcher);

    const missingId = await drain(
      adapter.invoke({
        toolName: 'message_subagent',
        input: { subagentId: '  ', message: 'hi' },
        agent,
        model,
        userSettings,
        executionContext: { conversationId: 'parent-conv' },
      }),
    );
    expect(missingId.result.text).toContain('requires a "subagentId"');

    const missingMessage = await drain(
      adapter.invoke({
        toolName: 'message_subagent',
        input: { subagentId: 'child-1', message: '   ' },
        agent,
        model,
        userSettings,
        executionContext: { conversationId: 'parent-conv' },
      }),
    );
    expect(missingMessage.result.text).toContain('requires a non-empty "message"');
  });
});

describe('AgentToolInvocationAdapter · ask_parent', () => {
  it("routes ask_parent to the dispatcher using the caller conversation as the child and returns the parent's answer", async () => {
    const calls: Array<{
      childConversationId: string;
      question: string;
      context?: string;
    }> = [];
    const dispatcher: SubagentMessageDispatcherContract = {
      dispatch: async () => ({ text: '' }),
      askParentFromChild: async (input) => {
        calls.push({
          childConversationId: input.childConversationId,
          question: input.question,
          context: input.context,
        });
        return { answer: 'yes, proceed' };
      },
    } as SubagentMessageDispatcherContract;

    const adapter = new AgentToolInvocationAdapter(advisorExecutor, subagentExecutor, dispatcher);
    const { result } = await drain(
      adapter.invoke({
        toolName: 'ask_parent',
        input: { question: 'should I proceed?', context: 'finished step 1' },
        agent,
        model,
        userSettings,
        executionContext: { conversationId: 'child-conv' },
      }),
    );

    expect(result).toEqual({ text: 'yes, proceed' });
    expect(calls).toEqual([
      {
        childConversationId: 'child-conv',
        question: 'should I proceed?',
        context: 'finished step 1',
      },
    ]);
  });

  it('degrades to a best-judgement fallback when there is no parent (dispatcher returns null)', async () => {
    const dispatcher: SubagentMessageDispatcherContract = {
      dispatch: async () => ({ text: '' }),
      askParentFromChild: async () => null,
    } as SubagentMessageDispatcherContract;

    const adapter = new AgentToolInvocationAdapter(advisorExecutor, subagentExecutor, dispatcher);
    const { result } = await drain(
      adapter.invoke({
        toolName: 'ask_parent',
        input: { question: 'anything?' },
        agent,
        model,
        userSettings,
        executionContext: { conversationId: 'root-conv' },
      }),
    );

    expect(result.text).toBe('Proceed using your best judgement.');
  });

  it('does not call the dispatcher without a conversation or question, and never throws', async () => {
    let called = false;
    const dispatcher: SubagentMessageDispatcherContract = {
      dispatch: async () => ({ text: '' }),
      askParentFromChild: async () => {
        called = true;
        return { answer: 'x' };
      },
    } as SubagentMessageDispatcherContract;

    const adapter = new AgentToolInvocationAdapter(advisorExecutor, subagentExecutor, dispatcher);

    const noConv = await drain(
      adapter.invoke({
        toolName: 'ask_parent',
        input: { question: 'hi' },
        agent,
        model,
        userSettings,
        executionContext: {},
      }),
    );
    expect(noConv.result.text).toBe('Proceed using your best judgement.');

    const noQuestion = await drain(
      adapter.invoke({
        toolName: 'ask_parent',
        input: { question: '   ' },
        agent,
        model,
        userSettings,
        executionContext: { conversationId: 'child-conv' },
      }),
    );
    expect(noQuestion.result.text).toBe('Proceed using your best judgement.');
    expect(called).toBe(false);
  });
});

it('forwards logical delivery identities, explicit retries and preserved ancestry for model agent tools', async () => {
  const calls: any[] = [];
  const dispatcher = {
    dispatch: async (input: any) => {
      calls.push(input);
      return { text: 'receipt' };
    },
    inspectDelivery: async (input: any) => ({ text: 'inspected', ...input }),
  } as unknown as SubagentMessageDispatcherContract;
  const adapter = new AgentToolInvocationAdapter(advisorExecutor, subagentExecutor, dispatcher);
  const invoke = (input: Record<string, unknown>, generationRunId = 'turn-one') =>
    drain(
      adapter.invoke({
        toolName: 'message_subagent',
        input: { subagentId: 'child', message: 'Same message', ...input },
        agent,
        model,
        userSettings,
        executionContext: { conversationId: 'parent', generationRunId, currentDepth: 1, maxDepth: 3, ancestorDeniedEngines: [{ kind: 'model', id: 'denied' }] },
      }),
    );
  await invoke({});
  await invoke({});
  await invoke({}, 'turn-two');
  await invoke({ operationId: 'explicit-recovery', retryFailed: true });
  expect(calls[0].operationId).toBe(calls[1].operationId);
  expect(calls[2].operationId).not.toBe(calls[0].operationId);
  expect(calls[3]).toMatchObject({
    operationId: 'explicit-recovery',
    retryFailed: true,
    executionContext: { currentDepth: 2, maxDepth: 3, ancestorDeniedEngines: [{ kind: 'model', id: 'denied' }] },
  });
  const inspection = await drain(
    adapter.invoke({
      toolName: 'inspect_subagent_delivery',
      input: { subagentId: 'child', receiptId: 'original' },
      agent,
      model,
      userSettings,
      executionContext: { conversationId: 'parent' },
    }),
  );
  expect(inspection.result.text).toBe('inspected');
  expect(calls).toHaveLength(4);
});
