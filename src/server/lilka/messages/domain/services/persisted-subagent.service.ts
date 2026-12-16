import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ExecutionJournalService } from '@/server/lilka/messages/journal/application/services/execution-journal.service';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { AgentScopeType } from '@/server/shared/enums/agents/agent-scope-type.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { reserveStreamBytes, runRetentionBudget, StreamCapacityError, StreamRunRetention } from '@/server/shared/helpers/http/stream-resource-budget';
import { journalTranscriptReferenceFromParts } from '@/server/shared/helpers/journal-transcript-reference';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { ConversationMessageProvenance, StoredStreamPart, SubagentGenerationResult } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import { MessageEntity } from '../entities/message.entity';
import { MessagesRepository } from '../repositories/messages.repository';
import { inlineAssistantId } from './inline-child-journal';
import { retainTranscriptValue } from './journal-transcript-retention';
import { JournalTranscriptSourceService } from './journal-transcript-source.service';
import { narrativePartText } from './stream-part-coalescence';
import { SubagentDeliveryService } from './subagent-delivery.service';

export type PersistedInlineSubagent = {
  conversationId: UUID;
  agent: AgentEntity;
  conversationMessage: ConversationMessageProvenance;
  generationRunId: UUID;
  userMessageId: UUID;
  accountUserId: UUID;
  receipt?: import('@/server/shared/types/message-generation.type').SubagentDeliveryReceipt;
};

/** Owns durable child identities; runtime execution remains with the existing executors. */
@Injectable()
export class PersistedSubagentService {
  constructor(
    private readonly db: DataSource,
    private readonly settings: UserSettingsContract,
    private readonly messages: MessagesRepository,
    @Optional() private readonly deliveries?: SubagentDeliveryService,
    @Optional() private readonly journal?: ExecutionJournalService,
    @Optional() private readonly traces?: ExecutionTraceService,
    @Optional() private readonly transcriptSources?: JournalTranscriptSourceService,
  ) {}

  private displayName(requested: string | undefined, fallback: string): string {
    if (requested === undefined) return fallback;
    const name = requested.trim();
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Reject control characters in user-visible chat names.
    if (!name || name.length > 120 || /[\u0000-\u001f]/.test(name)) throw new BadRequestException('SUBAGENT_NAME_INVALID');
    return name;
  }

  private async principal(preferred?: UUID): Promise<UUID> {
    const settings = await this.settings.getOrCreateDefault();
    const current = (settings.activeAccountId ?? settings.id) as UUID;
    if (preferred && preferred !== current) throw new Error('SUBAGENT_PRINCIPAL_CHANGED');
    return current;
  }

  private async parent(manager: EntityManager, id: UUID, principal: UUID): Promise<ConversationEntity> {
    const parent = await manager.getRepository(ConversationEntity).findOneByOrFail({ id });
    if (parent.projectId) {
      const project = await manager.getRepository(ProjectEntity).findOneByOrFail({ id: parent.projectId });
      if (project.ownerId !== principal) throw new Error('SUBAGENT_PROJECT_NOT_OWNED');
    }
    return parent;
  }

  private async saveChild(manager: EntityManager, parent: ConversationEntity, target: AgentEntity, id: UUID, title?: string) {
    if ((target.scopeProjectId ?? null) !== (parent.projectId ?? null)) throw new Error('SUBAGENT_TARGET_PROJECT_MISMATCH');
    const repo = manager.getRepository(ConversationEntity);
    const existing = await repo.findOneBy({ id });
    if (existing) {
      if (existing.parentConversationId !== parent.id || existing.targetId !== target.id || existing.projectId !== parent.projectId)
        throw new Error('SUBAGENT_IDENTITY_CONFLICT');
      return existing;
    }
    return repo.save({
      id,
      title: this.displayName(title, target.name),
      kind: ConversationKind.AGENT,
      surface: ConversationSurface.CHAT,
      targetId: target.id,
      targetName: target.name,
      projectId: parent.projectId ?? null,
      parentConversationId: parent.id,
      parentHistoryAccess: false,
      isSubagent: true,
      userControlled: false,
    });
  }

  async create(input: {
    parentConversationId: UUID;
    targetAgentId: UUID;
    title?: string;
    subagentId?: UUID;
    accountUserId?: UUID;
  }): Promise<ConversationEntity> {
    const principal = await this.principal(input.accountUserId);
    return runSerializedTransaction(this.db, async (manager) => {
      const parent = await this.parent(manager, input.parentConversationId, principal);
      const target = await manager.getRepository(AgentEntity).findOneByOrFail({ id: input.targetAgentId });
      return this.saveChild(manager, parent, target, input.subagentId ?? (randomUUID() as UUID), input.title);
    });
  }

  async beginInline(input: {
    parentConversationId: UUID;
    parentAgent: AgentEntity;
    model: ModelEntity;
    prompt: string;
    systemPrompt: string;
    accountUserId?: UUID;
    title?: string;
  }): Promise<PersistedInlineSubagent> {
    const principal = await this.principal(input.accountUserId);
    const id = randomUUID() as UUID;
    const generationRunId = randomUUID() as UUID;
    return runSerializedTransaction(this.db, async (manager) => {
      const parent = await this.parent(manager, input.parentConversationId, principal);
      if (parent.targetId !== input.parentAgent.id) throw new Error('SUBAGENT_CALLER_MISMATCH');
      const agentRepo = manager.getRepository(AgentEntity);
      // Copy persisted configuration, never relation identities or runtime-only flags.
      const columns = Object.fromEntries(
        agentRepo.metadata.columns.filter((column) => !column.isPrimary).map((column) => [column.propertyName, column.getEntityValue(input.parentAgent)]),
      );
      const agent = await agentRepo.save(
        agentRepo.create({
          ...columns,
          id: randomUUID() as UUID,
          name: this.displayName(input.title, `Subagent · ${input.parentAgent.name}`),
          type: AgentType.INTERNAL,
          systemPrompt: input.systemPrompt,
          scopeType: parent.projectId ? AgentScopeType.PROJECT : AgentScopeType.GLOBAL,
          scopeProjectId: parent.projectId ?? null,
          model: { id: input.model.id },
          executionSequence: [{ type: 'model', id: input.model.id }],
          fallbackModelIds: [],
          fallbackAcpProviderIds: [],
          acpProvider: null,
          acpCommand: null,
          acpArgs: null,
          acpEnv: null,
        }),
      );
      const permissions = (input.parentAgent.toolCallPermissions ?? []).map((permission) => ({
        id: randomUUID() as UUID,
        agentId: agent.id,
        kind: permission.kind,
        toolId: permission.toolId ?? null,
        mcpId: permission.mcpId ?? null,
        skillId: permission.skillId ?? null,
        advisorAgentId: permission.advisorAgentId ?? null,
        advisorPolicy: permission.advisorPolicy ?? null,
      }));
      if (permissions.length) await manager.getRepository(ToolCallPermissionEntity).save(permissions);
      agent.toolCallPermissions = input.parentAgent.toolCallPermissions ?? [];
      const conversation = await this.saveChild(manager, parent, agent, id, input.title);
      const conversationMessage: ConversationMessageProvenance = {
        sourceConversationId: parent.id,
        sourceConversationTitle: parent.title?.trim() || parent.id,
        targetConversationId: conversation.id,
        targetConversationTitle: conversation.title,
        message: input.prompt,
      };
      const acceptedAt = new Date();
      // Publish the child identity only together with its attributed first message.
      const user = await manager.getRepository(MessageEntity).save({
        role: MessageRole.USER,
        actorUserId: principal,
        generationRunId,
        content: [{ type: 'text', text: input.prompt }],
        input: input.prompt,
        conversationId: conversation.id,
        acceptedAt,
        createdAt: acceptedAt,
        persistedAt: acceptedAt,
        lifecycleStatus: 'completed',
        providerMetadata: { conversationMessage },
      });
      const receipt = this.deliveries
        ? await this.deliveries.acceptInTransaction(
            manager,
            {
              callerConversationId: parent.id,
              subagentId: conversation.id,
              messageId: user.id,
              generationRunId,
              conversationMessage,
              accountUserId: principal,
            },
            principal,
          )
        : undefined;
      return { conversationId: conversation.id, agent, conversationMessage, generationRunId, userMessageId: user.id, accountUserId: principal, receipt };
    });
  }

  async finishInline(
    handle: PersistedInlineSubagent,
    initialResult: SubagentGenerationResult,
    error?: unknown,
    adopt?: (value: unknown) => void,
  ): Promise<SubagentGenerationResult> {
    let result = initialResult;
    const retention = new StreamRunRetention();
    const extraReleases: Array<() => void> = [];
    let extraBytes = 0;
    const reserveExtra = (bytes: number) => {
      if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes + extraBytes + retention.snapshot().reservedBytes > 8 * 1024 * 1024)
        throw new StreamCapacityError('Inline canonical retention exceeds 8MiB');
      const release = reserveStreamBytes(runRetentionBudget, bytes);
      extraBytes += bytes;
      extraReleases.push(release);
      return release;
    };
    try {
      const failed = error !== undefined || Boolean(result.error) || Boolean(result.cancelled) || result.finishReason === 'error';
      const errorText = error instanceof Error ? error.message : error !== undefined ? String(error) : result.error;
      let executionId: string | null = null;
      let modelCallId: string | null = null;
      let committed: StoredStreamPart[] = [];
      let capturedAnchor: { executionId: string; modelCallId: string } | undefined;
      if (this.journal) {
        const rows = await this.db.query(
          `SELECT t.id FROM execution_trace_entity t JOIN conversation_entity c ON c.id=t.conversationId
        LEFT JOIN project_entity p ON p.id=c.projectId WHERE t.conversationId=? AND t.generationRunId=? AND t.kind='conversation'
        AND t.projectId IS c.projectId AND (c.projectId IS NULL OR p.ownerId=?) AND (t.principalId IS NULL OR t.principalId=?) LIMIT 2`,
          [handle.conversationId, handle.generationRunId, handle.accountUserId, handle.accountUserId],
        );
        if (rows.length > 1) throw new Error('INLINE_CHILD_JOURNAL_AMBIGUOUS');
        executionId = rows[0]?.id ?? null;
        if (executionId && this.transcriptSources) {
          const captured = await this.transcriptSources.capture(
            executionId,
            { ownerKind: 'inline-child', principalId: handle.accountUserId, conversationId: handle.conversationId, generationRunId: handle.generationRunId },
            (value) => retainTranscriptValue(retention, value),
          );
          committed = captured.streamParts;
          if (journalTranscriptReferenceFromParts(committed) && captured.anchor) capturedAnchor = captured.anchor;
          if (failed) result = { ...result, text: captured.text };
        } else if (failed && executionId) {
          await this.journal.visitCommittedConversationParts(executionId, (part) => retention.append(committed, part));
        }
        if (failed && !this.transcriptSources) {
          const narrative = committed.filter((part) => ['text', 'text-delta'].includes(part.type));
          reserveExtra(narrative.reduce((bytes, part) => bytes + Buffer.byteLength(narrativePartText(part)), 0) * 2 + 256);
          const text = narrative.map(narrativePartText).join('');
          result = { ...result, text };
        }
        const [call] = executionId
          ? await this.db.query('SELECT id FROM execution_model_call_entity WHERE executionId=? ORDER BY rowid DESC LIMIT 1', [executionId])
          : [];
        modelCallId = capturedAnchor?.modelCallId ?? call?.id ?? null;
      }
      const persisted = await this.messages.createAssistantConversationMessage(
        handle.conversationId,
        {
          ...(capturedAnchor ? { journalTranscriptAnchor: capturedAnchor } : {}),
          text: result.text,
          usage: result.usage,
          finishReason: failed ? 'error' : result.finishReason,
          providerMetadata: { ...result.providerMetadata, agent: { id: handle.agent.id, name: handle.agent.name } },
          // Worker receipts must also be visible in the leader's own persisted chat.
          streamParts:
            this.transcriptSources && executionId
              ? committed
              : failed && this.journal
                ? committed
                : result.results?.length
                  ? [
                      { type: 'tool-call' as const, toolCallId: `children:${handle.generationRunId}`, toolName: 'spawn_subagent_team', input: {} },
                      {
                        type: 'tool-result' as const,
                        toolCallId: `children:${handle.generationRunId}`,
                        toolName: 'spawn_subagent_team',
                        output: { results: result.results },
                      },
                    ]
                  : [],
        },
        handle.accountUserId,
        handle.generationRunId,
        {
          id: inlineAssistantId(handle.generationRunId),
          lifecycleStatus: failed ? (result.cancelled ? 'cancelled' : 'failed') : 'completed',
          executionId,
          modelCallId,
          at: new Date(),
        },
      );
      // Identity reconciliation can return an earlier terminal row. Its canonical
      // result wins over a later cancellation/error; never regress completed.
      const [metadata] = await this.db.query(
        `SELECT lifecycleStatus,length(CAST(content AS BLOB)) bytes FROM message_entity WHERE id=? AND conversationId=? AND generationRunId=? AND role='assistant'`,
        [persisted.id, handle.conversationId, handle.generationRunId],
      );
      if (!metadata || !['completed', 'failed', 'cancelled'].includes(metadata.lifecycleStatus)) throw new Error('INLINE_CANONICAL_NOT_TERMINAL');
      const bytes = Number(metadata.bytes ?? 0),
        cost = bytes * 4 + 256;
      if (!Number.isSafeInteger(bytes) || bytes < 0 || cost + retention.snapshot().reservedBytes > 8 * 1024 * 1024)
        throw new StreamCapacityError('Inline canonical retention exceeds 8MiB');
      const releaseCanonical = reserveExtra(cost);
      try {
        const [canonical] = await this.db.query(
          `SELECT CASE WHEN length(CAST(content AS BLOB))<=? THEN content ELSE NULL END content FROM message_entity WHERE id=? AND conversationId=? AND generationRunId=? AND role='assistant'`,
          [bytes, persisted.id, handle.conversationId, handle.generationRunId],
        );
        if (typeof canonical?.content !== 'string') throw new Error('INLINE_CANONICAL_CONTENT_CHANGED');
        const decoded: unknown = JSON.parse(canonical.content);
        const text =
          typeof decoded === 'string'
            ? decoded
            : Array.isArray(decoded)
              ? decoded
                  .flatMap((part) => (part && typeof part === 'object' && part.type === 'text' && typeof part.text === 'string' ? [part.text] : []))
                  .join('')
              : '';
        const canonicalFailed = metadata.lifecycleStatus !== 'completed',
          cancelled = metadata.lifecycleStatus === 'cancelled';
        result = { ...result, text, error: canonicalFailed ? errorText || 'Child generation failed' : undefined, cancelled };
        // The adapter adopts before this inner reconstruction owner is released.
        adopt?.(result);
        if (executionId)
          await runSerializedTransaction(this.db, async (manager) => {
            await manager.query('UPDATE response_part_batch_entity SET messageId=? WHERE executionId=? AND messageId IS NULL', [persisted.id, executionId]);
            await manager.query('UPDATE trace_event_entity SET messageId=? WHERE traceId=? AND modelCallId IS NOT NULL AND messageId IS NULL', [
              persisted.id,
              executionId,
            ]);
          });
        if (this.traces) {
          const [trace] = await this.db.query(
            "SELECT id,status FROM execution_trace_entity WHERE conversationId=? AND generationRunId=? AND kind='conversation' LIMIT 1",
            [handle.conversationId, handle.generationRunId],
          );
          if (trace?.status === 'running') await this.traces.closeExecution(trace.id, canonicalFailed ? 'failed' : 'completed');
        }
        const receipt = handle.receipt && this.deliveries ? await this.deliveries.finish(handle.receipt, { text, error: result.error, cancelled }) : undefined;
        return {
          ...result,
          ...receipt,
          subagentId: handle.conversationId,
          conversationId: handle.conversationId,
          conversationMessage: handle.conversationMessage,
        };
      } finally {
        releaseCanonical();
      }
    } finally {
      retention.clear();
      for (const release of extraReleases) release();
    }
  }
}
