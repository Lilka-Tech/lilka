import { recoverOrphanSubagentReceipts, releaseDeferredReceiptRecovery } from './subagent-receipt-recovery';
import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, type OnModuleInit, type OnModuleDestroy } from '@nestjs/common';
import { DataSource, type EntityManager, MoreThanOrEqual, Not } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { resolveAuthorIdentity } from '@/server/lilka/user-settings/domain/services/author-identity.resolver';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { ConversationMessageProvenance, SubagentDeliveryReceipt } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import { MessageEntity } from '../entities/message.entity';

const executionInstance = randomUUID();
const activeExecutions = new Set<string>();

type Scope = { callerConversationId: UUID; subagentId: UUID; accountUserId?: UUID; operationId?: string };

@Injectable()
export class SubagentDeliveryService implements OnModuleInit, OnModuleDestroy {
  private receiptRecovery = { recovered: 0, skipped: 0 };
  async onModuleInit(): Promise<void> {
    this.receiptRecovery = await recoverOrphanSubagentReceipts(this.db, (runId) => activeExecutions.has(runId));
  }
  async runPostListenBootstrap(): Promise<void> {
    const report = await recoverOrphanSubagentReceipts(this.db, (runId) => activeExecutions.has(runId), true);
    this.receiptRecovery = { recovered: this.receiptRecovery.recovered + report.recovered, skipped: report.skipped };
  }
  onModuleDestroy(): void {
    releaseDeferredReceiptRecovery(this.db);
  }
  receiptRecoveryDiagnostics() {
    return { ...this.receiptRecovery };
  }
  private operationSchema?: Promise<void>;
  constructor(
    private readonly db: DataSource,
    private readonly settings: UserSettingsContract,
  ) {}

  private async principal(preferred?: UUID): Promise<UUID> {
    const settings = await this.settings.getOrCreateDefault();
    const current = (settings.activeAccountId ?? settings.id) as UUID;
    if (preferred && preferred !== current) throw new BadRequestException('SUBAGENT_PRINCIPAL_CHANGED');
    return current;
  }

  private async scope(manager: EntityManager, input: Scope, principal: UUID) {
    const repo = manager.getRepository(ConversationEntity);
    const parent = await repo.findOneByOrFail({ id: input.callerConversationId });
    const child = await repo.findOneByOrFail({ id: input.subagentId });
    if (child.parentConversationId !== parent.id || child.projectId !== parent.projectId) throw new BadRequestException('SUBAGENT_DELIVERY_SCOPE_MISMATCH');
    if (parent.projectId) {
      const project = await manager.getRepository(ProjectEntity).findOneByOrFail({ id: parent.projectId });
      if (project.ownerId !== principal) throw new BadRequestException('SUBAGENT_PROJECT_NOT_OWNED');
    }
    return { parent, child };
  }

  /** Atomically reserves a logical send before any USER or provider execution. */
  async claimOperation(input: Scope & { operationId: string; message: string; retryFailed?: boolean; scopedCoordinator?: boolean }): Promise<{
    mode: 'execute' | 'replay' | 'in_flight' | 'retry' | 'reconciliation';
    generationRunId: UUID;
    receiptId: UUID;
    receipt?: SubagentDeliveryReceipt;
  }> {
    if (!input.operationId.trim() || input.operationId.length > 512) throw new BadRequestException('SUBAGENT_OPERATION_ID_INVALID');
    await this.onModuleInit();
    const principal = await this.principal(input.accountUserId);
    const author = resolveAuthorIdentity(await this.settings.getOrCreateDefault());
    if (author.authorId !== principal) throw new BadRequestException('SUBAGENT_PRINCIPAL_CHANGED');
    const id = createHash('sha256')
      .update(JSON.stringify([principal, input.callerConversationId, input.subagentId, input.operationId]))
      .digest('hex');
    const inputHash = createHash('sha256').update(input.message.trim()).digest('hex');
    this.operationSchema ??= runSerializedTransaction(this.db, async (manager) => {
      await manager.query(
        'CREATE TABLE IF NOT EXISTS subagent_delivery_operation (id varchar PRIMARY KEY NOT NULL, callerConversationId varchar NOT NULL REFERENCES conversation_entity(id) ON DELETE CASCADE, subagentId varchar NOT NULL REFERENCES conversation_entity(id) ON DELETE CASCADE, principalId varchar NOT NULL, operationId varchar NOT NULL, inputHash varchar NOT NULL, receiptId varchar NOT NULL, ownerInstance varchar)',
      );
      const columns = await manager.query('PRAGMA table_info(subagent_delivery_operation)');
      if (!columns.some((column: { name: string }) => column.name === 'ownerInstance'))
        await manager.query('ALTER TABLE subagent_delivery_operation ADD COLUMN ownerInstance varchar');
    });
    await this.operationSchema;
    return runSerializedTransaction(this.db, async (manager) => {
      const { parent, child } = await this.scope(manager, input, principal);
      const grant = await manager
        .getRepository(ToolCallPermissionEntity)
        .findOneBy({ agentId: parent.targetId as UUID, kind: 'advisor' as never, advisorAgentId: child.targetId as UUID });
      if (!grant) throw new BadRequestException('SUBAGENT_DELIVERY_NOT_GRANTED');
      const [saved] = await manager.query('SELECT * FROM subagent_delivery_operation WHERE id=?', [id]);
      const messages = manager.getRepository(MessageEntity);
      const createIncoming = async (runId: UUID) => {
        const conversationMessage: ConversationMessageProvenance = {
          sourceConversationId: parent.id,
          sourceConversationTitle: parent.title?.trim() || parent.id,
          targetConversationId: child.id,
          targetConversationTitle: child.title?.trim() || child.id,
          message: input.message.trim(),
        };
        const now = new Date();
        const user = await messages.save({
          role: MessageRole.USER,
          actorUserId: principal,
          authorName: author.authorName,
          generationRunId: runId,
          content: [{ type: 'text', text: conversationMessage.message }],
          contextExcluded: false,
          input: conversationMessage.message,
          conversationId: child.id,
          providerMetadata: { conversationMessage },
          lifecycleStatus: 'completed',
          acceptedAt: now,
          createdAt: now,
          persistedAt: now,
        });
        const receipt = await this.acceptInTransaction(manager, { ...input, messageId: user.id, generationRunId: runId, conversationMessage }, principal);
        activeExecutions.add(runId);
        return { mode: 'execute' as const, generationRunId: runId, receiptId: runId, receipt };
      };
      if (!saved) {
        const runId = randomUUID() as UUID;
        await manager.query(
          'INSERT INTO subagent_delivery_operation(id,callerConversationId,subagentId,principalId,operationId,inputHash,receiptId,ownerInstance) VALUES (?,?,?,?,?,?,?,?)',
          [id, parent.id, child.id, principal, input.operationId, inputHash, runId, executionInstance],
        );
        return createIncoming(runId);
      }
      if (saved.inputHash !== inputHash) throw new BadRequestException('SUBAGENT_OPERATION_PAYLOAD_CONFLICT');
      const user = await messages.findOneBy({ conversationId: child.id, generationRunId: saved.receiptId, role: MessageRole.USER });
      const receipt = user?.providerMetadata?.subagentDelivery as SubagentDeliveryReceipt | undefined;
      if (!receipt) {
        // Only an unowned legacy reservation can be reclaimed. Atomic current claims never expose this gap.
        if (saved.ownerInstance || user) throw new BadRequestException('SUBAGENT_DELIVERY_RECONCILIATION_REQUIRED');
        await manager.query('UPDATE subagent_delivery_operation SET ownerInstance=? WHERE id=?', [executionInstance, id]);
        return createIncoming(saved.receiptId);
      }
      if (receipt.executionStatus === 'completed')
        return { mode: 'replay', generationRunId: receipt.generationRunId as UUID, receiptId: saved.receiptId, receipt };
      if (receipt.error === 'runtime_restart')
        return { mode: 'reconciliation' as const, generationRunId: receipt.generationRunId as UUID, receiptId: saved.receiptId, receipt };
      if (receipt.executionStatus === 'processing' || !input.retryFailed)
        return {
          mode:
            receipt.executionStatus === 'processing'
              ? saved.ownerInstance === executionInstance && activeExecutions.has(receipt.generationRunId)
                ? 'in_flight'
                : 'reconciliation'
              : 'replay',
          generationRunId: receipt.generationRunId as UUID,
          receiptId: saved.receiptId,
          receipt,
        };
      const newerOrAmbiguousUsers = await messages.count({
        where: { conversationId: child.id, role: MessageRole.USER, id: Not(user!.id), createdAt: MoreThanOrEqual(user!.createdAt) },
      });
      if (newerOrAmbiguousUsers) throw new BadRequestException('SUBAGENT_RETRY_SUPERSEDED');
      const previous = await messages.find({ where: { conversationId: child.id, generationRunId: receipt.generationRunId, role: MessageRole.ASSISTANT } });
      if (!input.scopedCoordinator && previous.some((message) => message.streamParts?.some((part) => part.type === 'tool-call' || part.type === 'tool-result')))
        throw new BadRequestException('SUBAGENT_RETRY_EFFECTS_REQUIRE_RECONCILIATION');
      const nextRunId = randomUUID() as UUID;
      const updated: SubagentDeliveryReceipt = {
        ...receipt,
        generationRunId: nextRunId,
        executionStatus: 'processing',
        text: '',
        error: undefined,
        attempt: (receipt.attempt ?? 1) + 1,
        attemptHistory: [
          ...(receipt.attemptHistory ?? []),
          {
            generationRunId: receipt.generationRunId,
            executionStatus: receipt.executionStatus,
            text: receipt.text,
            ...(receipt.error ? { error: receipt.error } : {}),
          },
        ],
      };
      const source = await messages.findOneByOrFail({ id: receipt.sourceMessageId as UUID });
      await messages.update(source.id, {
        streamParts: this.parts(updated),
        providerMetadata: { ...source.providerMetadata, subagentDeliveryReceipt: updated },
      });
      await messages.update(user!.id, { providerMetadata: { ...user!.providerMetadata, subagentDelivery: updated } });
      await manager.query('UPDATE subagent_delivery_operation SET ownerInstance=? WHERE id=?', [executionInstance, id]);
      activeExecutions.add(nextRunId);
      return { mode: 'retry', generationRunId: nextRunId, receiptId: saved.receiptId, receipt: updated };
    });
  }

  private parts(receipt: SubagentDeliveryReceipt) {
    const toolCallId = `delivery:${receipt.receiptId}`;
    return [
      { type: 'tool-call', toolCallId, toolName: 'message_subagent', input: { subagentId: receipt.subagentId, message: receipt.conversationMessage.message } },
      { type: 'tool-result', toolCallId, toolName: 'message_subagent', output: { ...receipt, durableReceipt: true } },
    ];
  }

  async accept(
    input: Scope & { messageId: UUID; generationRunId: UUID; conversationMessage: ConversationMessageProvenance },
  ): Promise<SubagentDeliveryReceipt> {
    await this.onModuleInit();
    const principal = await this.principal(input.accountUserId);
    return runSerializedTransaction(this.db, (manager) => this.acceptInTransaction(manager, input, principal));
  }

  /** Internal composition point for atomically creating a named inline child and both receipts. */
  async acceptInTransaction(
    manager: EntityManager,
    input: Scope & { messageId: UUID; generationRunId: UUID; conversationMessage: ConversationMessageProvenance },
    principal: UUID,
  ): Promise<SubagentDeliveryReceipt> {
    const { parent, child } = await this.scope(manager, input, principal);
    const messages = manager.getRepository(MessageEntity);
    const user = await messages.findOneByOrFail({ id: input.messageId });
    if (user.conversationId !== child.id || user.role !== MessageRole.USER || user.generationRunId !== input.generationRunId || user.actorUserId !== principal)
      throw new BadRequestException('SUBAGENT_DELIVERY_MESSAGE_MISMATCH');
    const provenance = user.providerMetadata?.conversationMessage as ConversationMessageProvenance | undefined;
    const content =
      typeof user.content === 'string'
        ? user.content
        : user.content.flatMap((p) => (p.type === 'text' && 'text' in p && typeof p.text === 'string' ? [p.text] : [])).join('');
    if (
      !provenance ||
      provenance.sourceConversationId !== parent.id ||
      provenance.targetConversationId !== child.id ||
      provenance.message !== content ||
      (Object.keys(input.conversationMessage) as Array<keyof ConversationMessageProvenance>).some((key) => input.conversationMessage[key] !== provenance[key])
    )
      throw new BadRequestException('SUBAGENT_DELIVERY_PROVENANCE_MISMATCH');
    const existing = user.providerMetadata?.subagentDelivery as SubagentDeliveryReceipt | undefined;
    if (existing?.receiptId === input.generationRunId && existing.sourceMessageId) return existing;
    const sourceMessageId = randomUUID() as UUID;
    const receipt: SubagentDeliveryReceipt = {
      receiptId: input.generationRunId,
      messageId: user.id,
      sourceMessageId,
      generationRunId: input.generationRunId,
      subagentId: child.id,
      conversationId: child.id,
      deliveryStatus: 'received',
      executionStatus: 'processing',
      ...(input.operationId ? { operationId: input.operationId, attempt: 1 } : {}),
      conversationMessage: input.conversationMessage,
      text: '',
    };
    const now = new Date();
    await messages.save({
      id: sourceMessageId,
      role: MessageRole.ASSISTANT,
      actorUserId: principal,
      content: '',
      output: '',
      conversationId: parent.id,
      contextExcluded: true,
      contextExclusionReason: 'subagent_delivery_receipt',
      streamParts: this.parts(receipt),
      providerMetadata: { subagentDeliveryReceipt: receipt },
      lifecycleStatus: 'completed',
      createdAt: now,
      completedAt: now,
      persistedAt: now,
    });
    await messages.update(user.id, { providerMetadata: { ...user.providerMetadata, subagentDelivery: receipt } });
    return receipt;
  }

  async finish(receipt: SubagentDeliveryReceipt, result: { text: string; error?: string; cancelled?: boolean }): Promise<SubagentDeliveryReceipt> {
    return runSerializedTransaction(this.db, async (manager) => {
      const messages = manager.getRepository(MessageEntity);
      const source = await messages.findOneByOrFail({ id: receipt.sourceMessageId as UUID });
      const user = await messages.findOneByOrFail({ id: receipt.messageId as UUID });
      const saved = source.providerMetadata?.subagentDeliveryReceipt as SubagentDeliveryReceipt | undefined;
      if (
        !saved ||
        saved.receiptId !== receipt.receiptId ||
        saved.messageId !== user.id ||
        saved.sourceMessageId !== source.id ||
        saved.receiptId !== user.generationRunId ||
        saved.subagentId !== user.conversationId ||
        saved.conversationMessage.sourceConversationId !== source.conversationId
      )
        throw new BadRequestException('SUBAGENT_DELIVERY_RECEIPT_MISMATCH');
      if (saved.executionStatus !== 'processing' || saved.generationRunId !== receipt.generationRunId) return saved;
      const updated: SubagentDeliveryReceipt = {
        ...saved,
        text: result.text,
        executionStatus: result.cancelled ? 'cancelled' : result.error ? 'failed' : 'completed',
        ...(result.error ? { error: result.error } : {}),
      };
      await messages.update(source.id, {
        streamParts: this.parts(updated),
        providerMetadata: { ...source.providerMetadata, subagentDeliveryReceipt: updated },
      });
      await messages.update(user.id, { providerMetadata: { ...user.providerMetadata, subagentDelivery: updated } });
      activeExecutions.delete(saved.generationRunId);
      return updated;
    });
  }

  async inspect(input: Scope & { receiptId: string }): Promise<SubagentDeliveryReceipt> {
    const principal = await this.principal(input.accountUserId);
    await this.scope(this.db.manager, input, principal);
    const messages = this.db.getRepository(MessageEntity);
    const user = await messages.findOneBy({ conversationId: input.subagentId, generationRunId: input.receiptId, role: MessageRole.USER });
    const receipt = user?.providerMetadata?.subagentDelivery as SubagentDeliveryReceipt | undefined;
    if (!receipt || receipt.conversationMessage.sourceConversationId !== input.callerConversationId || user?.actorUserId !== principal)
      throw new BadRequestException('SUBAGENT_DELIVERY_NOT_FOUND');
    if (receipt.executionStatus !== 'processing') return receipt;
    const assistant = await messages.findOneBy({ conversationId: input.subagentId, generationRunId: receipt.generationRunId, role: MessageRole.ASSISTANT });
    if (!assistant || !['completed', 'failed', 'cancelled'].includes(assistant.lifecycleStatus ?? '')) return receipt;
    const text =
      typeof assistant.content === 'string'
        ? assistant.content
        : assistant.content.flatMap((p) => (p.type === 'text' && 'text' in p && typeof p.text === 'string' ? [p.text] : [])).join('');
    return this.finish(receipt, {
      text,
      ...(assistant.lifecycleStatus === 'failed' ? { error: text || 'Child generation failed' } : {}),
      cancelled: assistant.lifecycleStatus === 'cancelled',
    });
  }
}
