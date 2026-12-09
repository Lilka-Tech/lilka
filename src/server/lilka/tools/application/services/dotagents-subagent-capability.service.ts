import { createHash, randomUUID } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { SubagentMessageDispatcherContract } from '@/server/lilka/messages/domain/contracts/subagent-message-dispatcher.contract';
import type { SubagentDiscoveryContext } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { SubagentToolScope, ToolExecutionScope } from '../../domain/types/tool.types';

/**
 * `subagents` capability surface for DotAgents bridge tools. It exposes the
 * subagent runtime captured for the current turn through `ToolExecutionScope`
 * (the in-process delegation context) plus the persisted-subagent dispatcher,
 * and nothing else: a tool can only reach the operations granted to it.
 */
@Injectable()
export class DotAgentsSubagentCapabilityService {
  constructor(@Optional() private readonly moduleRef?: ModuleRef) {}

  build(scope?: ToolExecutionScope): Record<string, unknown> {
    const context = scope?.subagent;
    const discovery = context?.discovery;
    const conversationId = (scope?.conversationId ?? undefined) as UUID | undefined;
    // The generation runtime binds the memory principal to the account identity,
    // which is the same principal the delivery ledger authorizes.
    const accountUserId = (scope?.memoryPrincipal ?? undefined) as UUID | undefined;

    const delegate = async (name: string, input: unknown): Promise<unknown> => {
      if (!discovery) throw new Error(`Subagent tool "${name}" is unavailable outside a subagent-capable turn`);
      return discovery.executeSubagent(name, asArguments(input));
    };

    return {
      spawn: (input: unknown) => {
        const args = asArguments(input);
        // The team leader loop owns worker concurrency: launch and return a handle.
        if (discovery?.workerRuntime) return discovery.workerRuntime.launch(args);
        return this.runDelegation(discovery, 'spawn_subagent', input);
      },
      spawnTeam: (input: unknown) => this.runDelegation(discovery, 'spawn_subagent_team', input),
      submitResult: async (input: unknown) => withControl(await delegate('submit_result', input), 'submit_result'),
      askParent: async (input: unknown) => {
        const args = asArguments(input);
        const question = String(args.question ?? '').trim();
        const questionContext = args.context !== undefined ? String(args.context) : undefined;
        if (!question) throw new Error('ask_parent requires a non-empty question');
        // A pause-capable loop reacts to the envelope and resumes with the
        // answer; otherwise the delegation context answers inline.
        if (discovery?.pauseParent)
          return {
            control: 'ask_parent',
            questionId: randomUUID(),
            question,
            ...(questionContext ? { context: questionContext } : {}),
            status: 'pending',
          };
        if (discovery) return delegate('ask_parent', input);
        const dispatcher = this.dispatcher();
        if (!dispatcher || !conversationId) return { text: 'Proceed using your best judgement.' };
        const reply = await dispatcher.askParentFromChild({
          childConversationId: conversationId,
          question,
          context: questionContext,
          depth: (context?.currentDepth ?? 0) + 1,
        });
        return { text: reply?.answer ?? 'Proceed using your best judgement.' };
      },
      message: async (input: unknown) => {
        if (discovery) return delegate('message_subagent', input);
        const args = asArguments(input);
        const dispatcher = this.dispatcher();
        if (!dispatcher) throw new Error('messaging persisted subagents is unavailable in this runtime');
        if (!conversationId) throw new Error('message_subagent can only be used inside a conversation that owns subagents');
        const subagentId = String(args.subagentId ?? '').trim();
        const message = String(args.message ?? '').trim();
        if (!subagentId) throw new Error('message_subagent requires a "subagentId"');
        if (!message) throw new Error('message_subagent requires a non-empty "message"');
        return dispatcher.dispatch({
          callerConversationId: conversationId,
          subagentId: subagentId as UUID,
          message,
          operationId: typeof args.operationId === 'string' ? args.operationId : defaultOperationId(context, subagentId, message),
          retryFailed: args.retryFailed === true,
          accountUserId,
        });
      },
      inspectDelivery: async (input: unknown) => {
        const args = asArguments(input);
        const dispatcher = this.dispatcher();
        if (!dispatcher) throw new Error('Subagent delivery inspection is unavailable in this runtime');
        if (!conversationId) throw new Error('Subagent delivery inspection requires an owning conversation');
        const subagentId = String(args.subagentId ?? '').trim();
        const receiptId = String(args.receiptId ?? '').trim();
        if (!subagentId || !receiptId) throw new Error('inspection requires subagentId and receiptId');
        return dispatcher.inspectDelivery({
          callerConversationId: conversationId,
          subagentId: subagentId as UUID,
          receiptId,
          accountUserId,
        });
      },
    };
  }

  /**
   * Runs a spawn through the delegation context. When the context can stream,
   * the events are re-emitted as preliminary tool results and the terminal
   * result becomes the tool result; otherwise the call blocks and returns it.
   */
  private async *runDelegation(discovery: SubagentDiscoveryContext | undefined, name: string, input: unknown): AsyncGenerator<unknown, void, unknown> {
    if (!discovery) throw new Error(`Subagent tool "${name}" is unavailable outside a subagent-capable turn`);
    const args = asArguments(input);
    if (!discovery.streamSubagent) {
      yield await discovery.executeSubagent(name, args);
      return;
    }
    const stream = discovery.streamSubagent(name, args);
    let next = await stream.next();
    while (!next.done) {
      yield { subagentEvent: next.value };
      next = await stream.next();
    }
    // The SDK takes the last yielded value as the terminal tool result.
    yield next.value;
  }

  private dispatcher(): SubagentMessageDispatcherContract | null {
    try {
      return this.moduleRef?.get(SubagentMessageDispatcherContract, { strict: false }) ?? null;
    } catch {
      return null;
    }
  }
}

function asArguments(input: unknown): Record<string, unknown> {
  return input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
}

/** Tags an accepted runtime result with its control envelope so the turn loop can react generically. */
function withControl(result: unknown, control: string): unknown {
  return result && typeof result === 'object' && !Array.isArray(result) ? { ...(result as Record<string, unknown>), control } : result;
}

function defaultOperationId(context: SubagentToolScope | undefined, subagentId: string, message: string): string | undefined {
  if (!context?.generationRunId) return undefined;
  return `${context.generationRunId}:message:${subagentId}:${createHash('sha256').update(message).digest('hex')}`;
}
