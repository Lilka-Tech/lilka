import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, type OnModuleInit, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { ConversationMessageProvenance, SubagentDeliveryReceipt } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationContract } from '../contracts/conversation.contract';
import type { SubagentExecutionContext } from '../contracts/subagent-executor.contract';
import { SubagentMessageDispatcherContract } from '../contracts/subagent-message-dispatcher.contract';
import { GenerateConversationStreamUseCase } from '../use-cases/generate-conversation-stream.use-case';
import { AcpTeamCoordinatorService } from './acp-team-coordinator.service';
import { SubagentDeliveryService } from './subagent-delivery.service';
import { SubagentDialogueCoordinator } from './subagent-dialogue-coordinator.service';

/**
 * Runs a `message_subagent` tool call against a PERSISTED subagent (a child conversation of the
 * caller). Validates that the target is a direct child of the caller's conversation, then runs one
 * generation turn on the child conversation reusing the normal conversation generation flow, and
 * returns the child's final reply as the tool result.
 *
 * Also wires the IDLE-PARENT side of the subagent↔parent dialogue (Task 4): when a persisted
 * subagent calls `ask_parent` while its parent conversation has no active generation, the
 * coordinator asks this service (via the registered starter) to run a parent turn whose prompt is
 * the subagent's question; the parent's reply is submitted back to the coordinator so the subagent
 * resumes. The dialogue is resolved pai↔filho by the parent conversation id.
 */
@Injectable()
export class SubagentMessageDispatcherService extends SubagentMessageDispatcherContract implements OnModuleInit {
  private readonly activeDrains = new Map<UUID, { count: number; inherited: boolean }>();
  constructor(
    @InjectPinoLogger(SubagentMessageDispatcherService.name)
    private readonly logger: PinoLogger,
    private readonly conversations: ConversationContract,
    private readonly moduleRef: ModuleRef,
    @Optional() private readonly dialogueCoordinator?: SubagentDialogueCoordinator,
    /** Test seam: when provided, used instead of resolving lazily from the module. */
    @Optional() private readonly generationOverride?: GenerateConversationStreamUseCase,
    @Optional() private readonly deliveryService?: SubagentDeliveryService,
  ) {
    super();
  }

  /**
   * Resolve the generation use case lazily. Eager constructor injection would force NestJS to
   * instantiate the whole capability-resolution chain (CapabilityCatalogService → ToolRepository)
   * at module boot, which breaks partial module graphs (e.g. integration tests that only boot
   * MessagesModule). Lazy resolution keeps the dispatcher inert until a dialogue actually runs.
   */
  private generation(): GenerateConversationStreamUseCase {
    return this.generationOverride ?? this.moduleRef.get(GenerateConversationStreamUseCase, { strict: false });
  }

  onModuleInit(): void {
    // Register the idle-parent starter so an idle parent conversation can answer a persisted
    // subagent's `ask_parent` question. Fire-and-forget: the drained turn submits the answer.
    this.dialogueCoordinator?.setIdleParentStarter((parentConversationId) => {
      void this.runIdleParentTurn(parentConversationId);
    });
  }

  async dispatch(input: {
    callerConversationId: UUID;
    subagentId: UUID;
    message: string;
    abortSignal?: AbortSignal;
    accountUserId?: UUID;
    maxWaitMs?: number;
    operationId?: string;
    retryFailed?: boolean;
    onAccepted?: (receipt: SubagentDeliveryReceipt) => Promise<void> | void;
    executionContext?: SubagentExecutionContext;
  }): Promise<{ text: string; conversationMessage: ConversationMessageProvenance } & Partial<Omit<SubagentDeliveryReceipt, 'text' | 'conversationMessage'>>> {
    const message = input.message?.trim();
    if (!message) throw new BadRequestException('message_subagent requires a non-empty "message".');

    const child = await this.conversations.queryById(input.subagentId);

    // Scope guard: the target MUST be a direct child of the caller conversation. A message cannot
    // address an unrelated conversation, a sibling, or the caller's own parent.
    if (!child.parentConversationId || child.parentConversationId !== input.callerConversationId) {
      throw new BadRequestException(`Subagent "${input.subagentId}" is not a child of the current conversation and cannot be messaged from here.`);
    }

    const agentId = child.targetId ?? undefined;
    if (!agentId) {
      throw new BadRequestException(`Subagent "${input.subagentId}" has no agent bound and cannot run a turn.`);
    }

    const parent = await this.conversations.queryById(input.callerConversationId);
    let conversationMessage: ConversationMessageProvenance = {
      sourceConversationId: input.callerConversationId,
      sourceConversationTitle: parent.title?.trim() || input.callerConversationId,
      targetConversationId: input.subagentId,
      targetConversationTitle: child.title?.trim() || input.subagentId,
      message,
    };

    this.logger.info(`Dispatching message_subagent to child ${input.subagentId} (parent ${input.callerConversationId})`);

    let coordinator: AcpTeamCoordinatorService | undefined;
    try {
      coordinator = this.moduleRef.get(AcpTeamCoordinatorService, { strict: false });
    } catch {
      /* Optional partial runtime. */
    }
    const team = Boolean(coordinator && (await coordinator.isTeamConversation(input.subagentId)));
    if (input.abortSignal?.aborted) throw input.abortSignal.reason;
    if (input.operationId && !this.deliveryService) throw new Error('SUBAGENT_IDEMPOTENCY_UNAVAILABLE');
    const claim = input.operationId
      ? await this.deliveryService!.claimOperation({ ...input, operationId: input.operationId, message, scopedCoordinator: team })
      : undefined;
    if (claim && (claim.mode === 'replay' || claim.mode === 'in_flight' || claim.mode === 'reconciliation')) {
      if (!claim.receipt) throw new Error(`SUBAGENT_DELIVERY_RECONCILIATION_REQUIRED: ${claim.receiptId}`);
      const existing = await this.deliveryService!.inspect({ ...input, receiptId: claim.receiptId });
      await input.onAccepted?.(existing);
      if (existing.executionStatus !== 'processing' && input.retryFailed && existing.executionStatus !== 'completed') return this.dispatch(input);
      if (claim.mode === 'reconciliation' && existing.executionStatus === 'processing')
        return { ...existing, text: 'Message remains persisted, but its previous execution is not confirmed active. Reconcile this receipt before any retry.' };
      return existing;
    }
    const generationRunId = claim?.generationRunId ?? (randomUUID() as UUID);
    let receipt: SubagentDeliveryReceipt | undefined = claim?.receipt;
    if (receipt) conversationMessage = receipt.conversationMessage;
    // Mark the caller (parent) conversation as draining for the duration of the child turn. The
    // parent is BLOCKED here waiting for the child's reply, so if the child calls `ask_parent` the
    // parent cannot answer concurrently (that would start a second generation on the same parent
    // conversation). The draining flag makes askParentFromChild degrade gracefully instead.
    const existingDrain = this.activeDrains.get(input.callerConversationId);
    const drain = existingDrain ?? { count: 0, inherited: Boolean(this.dialogueCoordinator?.isDraining(input.callerConversationId)) };
    drain.count += 1;
    this.activeDrains.set(input.callerConversationId, drain);
    if (!drain.inherited) this.dialogueCoordinator?.beginDrain(input.callerConversationId);
    const onAccepted = async (accepted: SubagentDeliveryReceipt) => {
      receipt = accepted;
      await input.onAccepted?.(accepted);
    };
    const work = (async () => {
      try {
        if (coordinator && team) {
          const result = await coordinator.continueTeam({ ...input, generationRunId, resumedReceipt: receipt, onAccepted });
          return { ...result, conversationMessage: result.conversationMessage ?? conversationMessage };
        }
        const stream = this.generation().execute({
          conversationId: input.subagentId,
          agentId: agentId as UUID,
          userPrompt: message,
          conversationMessage,
          resumeUserMessageId: receipt?.messageId as UUID | undefined,
          deliveryRecovery: claim?.mode === 'retry',
          projectId: child.projectId ?? undefined,
          generationRunId,
          lifecycleTrigger: 'manual',
          accountUserId: input.accountUserId,
          abortSignal: input.abortSignal,
          subagentExecutionContext: input.executionContext,
          onUserMessagePersisted: this.deliveryService
            ? async ({ messageId, generationRunId }) => {
                await onAccepted(receipt ?? (await this.deliveryService!.accept({ ...input, messageId, generationRunId, conversationMessage })));
              }
            : undefined,
        });

        // The use case yields stream chunks and RETURNS the final assistant text.
        let next = await stream.next();
        while (!next.done) next = await stream.next();
        const text = next.value ?? '';
        return receipt && this.deliveryService
          ? await this.deliveryService.finish(receipt, {
              text,
              ...(input.abortSignal?.aborted ? { error: 'Child generation cancelled', cancelled: true } : {}),
            })
          : { text, conversationMessage };
      } catch (error) {
        if (!receipt || !this.deliveryService) throw error;
        return await this.deliveryService.finish(receipt, {
          text: '',
          error: error instanceof Error ? error.message : String(error),
          cancelled: input.abortSignal?.aborted,
        });
      } finally {
        drain.count -= 1;
        if (!drain.count) {
          this.activeDrains.delete(input.callerConversationId);
          if (!drain.inherited) this.dialogueCoordinator?.endDrain(input.callerConversationId);
        }
      }
    })();
    // Keep the operation running after an acknowledgement; never resend the user message.
    void work.catch(() => undefined);
    const waitMs = Math.max(0, Math.min(input.maxWaitMs ?? 35_000, 35_000));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), waitMs);
    });
    try {
      const result = await Promise.race([work, timeout]);
      if (result) return result;
      if (receipt)
        return {
          ...receipt,
          text: 'Message received and persisted by the child chat. The response is still processing; inspect this receipt before deciding any next action.',
        };
      throw new Error(`SUBAGENT_DELIVERY_NOT_CONFIRMED: ${generationRunId}. Do not resend without checking the target chat.`);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  override inspectDelivery(input: { callerConversationId: UUID; subagentId: UUID; receiptId: string; accountUserId?: UUID }): Promise<SubagentDeliveryReceipt> {
    if (!this.deliveryService) return super.inspectDelivery(input);
    return this.deliveryService.inspect(input);
  }

  /**
   * Child-side of the persisted subagent↔parent dialogue. Resolves the asking conversation's parent
   * and routes the question through the coordinator keyed by the parent conversation id. The
   * coordinator starts an idle parent turn (via the registered starter) when the parent has no
   * active generation, then resolves this promise with the parent's answer. Returns `null` when
   * there is no parent or no coordinator so the caller resumes with its own judgement.
   */
  async askParentFromChild(input: {
    childConversationId: UUID;
    question: string;
    context?: string;
    depth?: number;
    abortSignal?: AbortSignal;
  }): Promise<{ answer: string } | null> {
    const coordinator = this.dialogueCoordinator;
    if (!coordinator) return null;

    const question = input.question?.trim();
    if (!question) return null;

    let child: Awaited<ReturnType<ConversationContract['queryById']>> | null = null;
    try {
      child = await this.conversations.queryById(input.childConversationId);
    } catch {
      child = null;
    }
    const parentConversationId = child?.parentConversationId ?? undefined;
    if (!parentConversationId) return null;

    // If the parent is already draining (e.g. it is mid-turn blocked on a `message_subagent` call to
    // this very child), it cannot answer a nested question without starting a concurrent generation
    // on the same conversation. Degrade gracefully so the child's turn does not deadlock.
    if (coordinator.isDraining(parentConversationId as UUID)) {
      this.logger.warn(`ask_parent from ${input.childConversationId} skipped: parent ${parentConversationId} is busy`);
      return { answer: 'Proceed using your best judgement.' };
    }

    this.logger.info(`ask_parent from persisted subagent ${input.childConversationId} → parent ${parentConversationId}`);

    const { promise } = coordinator.enqueueParentConversationQuestion({
      parentConversationId: parentConversationId as UUID,
      subagentId: input.childConversationId,
      depth: input.depth ?? 1,
      question,
      context: input.context,
      abortSignal: input.abortSignal,
    });

    const outcome = await promise;
    if (outcome.status === 'answered') return { answer: outcome.answer };
    // Cancelled or errored: let the subagent proceed rather than hang its turn.
    return { answer: 'Proceed using your best judgement.' };
  }

  /**
   * Drains the coordinator's queue for an idle parent conversation: for each pending question, runs
   * one parent generation turn whose prompt is the subagent's question, then submits the parent's
   * reply back to the coordinator. Serialized per parent conversation via the coordinator's
   * draining flag so overlapping questions share a single in-flight loop.
   */
  private async runIdleParentTurn(parentConversationId: UUID): Promise<void> {
    const coordinator = this.dialogueCoordinator;
    if (!coordinator) return;
    if (coordinator.isDraining(parentConversationId)) return;
    coordinator.beginDrain(parentConversationId);
    try {
      let parent: Awaited<ReturnType<ConversationContract['queryById']>> | null = null;
      try {
        parent = await this.conversations.queryById(parentConversationId);
      } catch {
        parent = null;
      }
      const agentId = parent?.targetId ?? undefined;

      while (true) {
        const pending = coordinator.peekNext(parentConversationId);
        if (!pending) break;

        if (!parent || !agentId) {
          coordinator.failQuestion(pending.questionId, 'Parent conversation is unavailable to answer.');
          continue;
        }
        try {
          const prompt = this.buildParentQuestionPrompt(pending.question, pending.context);
          const child = await this.conversations.queryById(pending.subagentId as UUID);
          const conversationMessage: ConversationMessageProvenance = {
            sourceConversationId: pending.subagentId,
            sourceConversationTitle: child.title?.trim() || pending.subagentId,
            targetConversationId: parentConversationId,
            targetConversationTitle: parent.title?.trim() || parentConversationId,
            message: pending.question,
          };
          const generationRunId = randomUUID() as UUID;
          const stream = this.generation().execute({
            conversationId: parentConversationId,
            agentId: agentId as UUID,
            userPrompt: prompt,
            conversationMessage,
            projectId: parent.projectId ?? undefined,
            generationRunId,
            lifecycleTrigger: 'manual',
          });
          let next = await stream.next();
          while (!next.done) next = await stream.next();
          const answer = (next.value ?? '').trim() || 'Proceed using your best judgement.';
          coordinator.submitAnswer(pending.questionId, answer);
        } catch (error) {
          coordinator.failQuestion(pending.questionId, error instanceof Error ? error.message : String(error));
        }
      }
    } finally {
      coordinator.endDrain(parentConversationId);
    }
  }

  private buildParentQuestionPrompt(question: string, context?: string): string {
    const contextSuffix = context?.trim() ? `\n\nAdditional context from the subagent:\n${context.trim()}` : '';
    return (
      `One of your subagents is blocked and asked you this question:\n\n"${question}"${contextSuffix}\n\n` +
      'Answer the question directly and concisely so the subagent can continue.'
    );
  }
}
