import type { ConversationMessageProvenance, SubagentDeliveryReceipt } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { SubagentExecutionContext } from './subagent-executor.contract';

/**
 * Dispatches a `message_subagent` tool call: runs one generation turn on a PERSISTED subagent
 * (a child conversation of the caller) and returns its final reply. Scope is enforced — the target
 * subagent MUST be a direct child of the caller's conversation — so a message cannot address an
 * unrelated conversation.
 *
 * This is the persisted counterpart to {@link SubagentExecutorContract.executeSubagentStream}, which
 * runs ephemeral in-process workers. Here the subagent is a durable conversation reached by id.
 */
export abstract class SubagentMessageDispatcherContract {
  abstract dispatch(input: {
    /** The conversation of the agent issuing the `message_subagent` call (the parent). */
    callerConversationId: UUID;
    /** The target subagent (child conversation) id. */
    subagentId: UUID;
    /** The message/prompt to deliver to the subagent. */
    message: string;
    abortSignal?: AbortSignal;
    accountUserId?: UUID;
    /** Runtime-only wait budget; acknowledgement never waits beyond the MCP request deadline. */
    maxWaitMs?: number;
    /** Durable identity of a logical send. Reuse for recovery, change for a new intentional send. */
    operationId?: string;
    retryFailed?: boolean;
    onAccepted?: (receipt: SubagentDeliveryReceipt) => Promise<void> | void;
    executionContext?: SubagentExecutionContext;
  }): Promise<{ text: string; conversationMessage?: ConversationMessageProvenance } & Partial<Omit<SubagentDeliveryReceipt, 'text' | 'conversationMessage'>>>;

  inspectDelivery(_input: { callerConversationId: UUID; subagentId: UUID; receiptId: string; accountUserId?: UUID }): Promise<SubagentDeliveryReceipt> {
    throw new Error('Subagent delivery inspection is unavailable in this runtime');
  }

  /**
   * Routes an `ask_parent` call raised by a PERSISTED subagent (child conversation) to its parent
   * conversation, resolving the parent↔child dialogue by `parentConversationId`. Works OUTSIDE an
   * active parent generation: when the parent is idle, the dialogue coordinator starts a parent turn
   * to answer the question. Returns the parent's answer so the subagent's turn can resume.
   *
   * The scope is implicit: the question is routed to the caller conversation's own parent, so a
   * subagent can only ever ask ITS parent. Returns `null` when the caller has no parent (a root
   * conversation) or when the dialogue runtime is unavailable, so the caller can degrade gracefully.
   */
  abstract askParentFromChild(input: {
    /** The child (subagent) conversation whose agent issued the `ask_parent` call. */
    childConversationId: UUID;
    /** The focused question for the parent. */
    question: string;
    /** Optional background for the parent to answer accurately. */
    context?: string;
    depth?: number;
    abortSignal?: AbortSignal;
  }): Promise<{ answer: string } | null>;
}
