import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, In, MoreThanOrEqual, type QueryDeepPartialEntity, Repository } from 'typeorm';
import { assertHistoryDiagnosticWriteAllowed } from '@/server/lilka/memories/domain/services/history-diagnostic-write-guard';
import { ContextSourceOwner } from '@/server/lilka/messages/domain/services/context-source-owner';
import { materializeJournalHistory, visitJournalMessageParts } from '@/server/lilka/messages/domain/services/journal-history-materializer';
import { preflightMessageJournalReference } from '@/server/lilka/messages/domain/services/message-journal-reference.service';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { journalTranscriptReferenceFromParts } from '@/server/shared/helpers/journal-transcript-reference';
import { runSerializedManagerTransaction, runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { AssistantGenerationResult, ParsedUserPrompt, StoredStreamPart } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { MessageEntity } from '../../domain/entities/message.entity';
import {
  type InterruptedAssistantPersistence,
  type MessageFieldRange,
  type MessageHistoryCursor,
  type MessageHistoryPage,
  type MessageStoredField,
  MessagesRepository,
  type PresentedHistoryMessage,
} from '../../domain/repositories/messages.repository';

const MESSAGE_PAYLOAD_FIELDS = [
  'content',
  'input',
  'output',
  'streamParts',
  'providerMetadata',
  'providerOptions',
  'usage',
  'authorName',
  'finishReason',
  'contextExclusionReason',
  'supersessionReason',
] as const;

@Injectable()
export class MessagesRepositoryAdapter implements MessagesRepository {
  constructor(
    @InjectRepository(MessageEntity)
    private readonly messageRepo: Repository<MessageEntity>,
    @InjectPinoLogger(MessagesRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async findById(id: UUID): Promise<MessageEntity> {
    this.logger.info(`Quering message by id: ${id}`);

    const result = await this.messageRepo.findOne({ where: { id } });

    if (!result) throw new NotFoundException(`Message not found: ${id}`);

    this.logger.info(`Found message: ${id}`);

    return result;
  }

  async findHistoryPageByTaskId(taskId: UUID, input: { before?: MessageHistoryCursor; limit?: number; search?: string } = {}): Promise<MessageHistoryPage> {
    return this.findHistoryPageByConversationId(taskId, input, 'taskId');
  }
  async getTaskStoredFieldRange(taskId: UUID, messageId: UUID, field: MessageStoredField, offset = 0, limitBytes = 16384): Promise<MessageFieldRange> {
    return this.getStoredFieldRange(taskId, messageId, field, offset, limitBytes, 'taskId');
  }
  async findBoundedTaskDetail(taskId: UUID, messageId: UUID): Promise<MessageEntity> {
    return this.findBoundedDetail(taskId, messageId, 'taskId');
  }

  async *iterateDurableHistory(conversationId: UUID): AsyncGenerator<MessageEntity> {
    let after: { id: string; createdAt: string } | undefined;
    const [ceiling] = await this.messageRepo.query('SELECT id,createdAt FROM message_entity WHERE conversationId=? ORDER BY createdAt DESC,id DESC LIMIT 1', [
      conversationId,
    ]);
    if (!ceiling) return;
    while (true) {
      const parameters: unknown[] = [conversationId, ceiling.createdAt, ceiling.createdAt, ceiling.id];
      let condition = '';
      if (after) {
        condition = ' AND (createdAt > ? OR (createdAt = ? AND id > ?))';
        parameters.push(after.createdAt, after.createdAt, after.id);
      }
      const rows = await this.messageRepo.query(
        `SELECT id,createdAt,${MESSAGE_PAYLOAD_FIELDS.map((name) => `COALESCE(length(CAST("${name}" AS BLOB)),0)`).join(' + ')} bytes FROM message_entity WHERE conversationId=? AND (createdAt < ? OR (createdAt = ? AND id <= ?))${condition} ORDER BY createdAt ASC,id ASC LIMIT 100`,
        parameters,
      );
      if (!rows.length) return;
      for (const row of rows) {
        if (row.bytes > 16 * 1024 * 1024) throw new Error('MESSAGE_EXPORT_PAYLOAD_BUDGET');
        yield await this.findDetailWithinBudget(conversationId, row.id, 16 * 1024 * 1024);
        after = row;
      }
    }
  }

  async visitDurableMessageJournalParts(
    conversationId: UUID,
    messageId: UUID,
    consume: (part: StoredStreamPart) => Promise<void>,
    signal?: AbortSignal,
  ): Promise<void> {
    const [row] = await this.messageRepo.query(
      'SELECT id,conversationId,CASE WHEN length(CAST(streamParts AS BLOB))<=2048 THEN streamParts ELSE NULL END streamParts FROM message_entity WHERE id=? AND conversationId=?',
      [messageId, conversationId],
    );
    if (!row || typeof row.streamParts !== 'string') throw new Error('JOURNAL_TRANSCRIPT_REFERENCE_REQUIRED');
    const message = { id: row.id, conversationId: row.conversationId, streamParts: JSON.parse(row.streamParts) } as MessageEntity;
    await visitJournalMessageParts(this.messageRepo.manager, message, consume, signal);
  }

  async getStoredFieldRange(
    conversationId: UUID,
    messageId: UUID,
    field: MessageStoredField,
    offset = 0,
    limitBytes = 16384,
    ownerField: 'conversationId' | 'taskId' = 'conversationId',
  ): Promise<MessageFieldRange> {
    if (
      !['content', 'input', 'output', 'streamParts', 'providerMetadata'].includes(field) ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isInteger(limitBytes) ||
      limitBytes < 4 ||
      limitBytes > 16384
    )
      throw new Error('MESSAGE_RANGE_INVALID');
    const [row] = await this.messageRepo.query(
      `SELECT length(COALESCE("${field}",'')) total, substr(COALESCE("${field}",''), ?, ?) text FROM message_entity WHERE id=? AND "${ownerField}"=?`,
      [offset + 1, Math.floor(limitBytes / 4), messageId, conversationId],
    );
    if (!row) throw new NotFoundException('MESSAGE_NOT_IN_CONVERSATION');
    const consumed = Array.from(row.text as string).length;
    if (offset > Number(row.total)) throw new Error('MESSAGE_RANGE_OFFSET_INVALID');
    return {
      field,
      offset,
      nextOffset: offset + consumed < Number(row.total) ? offset + consumed : null,
      totalCharacters: Number(row.total),
      text: row.text,
      offsetUnit: 'unicode-code-points',
    };
  }

  async findBoundedDetail(conversationId: UUID, messageId: UUID, ownerField: 'conversationId' | 'taskId' = 'conversationId'): Promise<MessageEntity> {
    return this.findDetailWithinBudget(conversationId, messageId, 262144, ownerField);
  }
  private async findDetailWithinBudget(
    ownerId: UUID,
    messageId: UUID,
    budget: number,
    ownerField: 'conversationId' | 'taskId' = 'conversationId',
  ): Promise<MessageEntity> {
    const size = MESSAGE_PAYLOAD_FIELDS.map((name) => `COALESCE(length(CAST(message."${name}" AS BLOB)),0)`).join(' + ');
    const message = await this.messageRepo
      .createQueryBuilder('message')
      .where('message.id=:messageId', { messageId })
      .andWhere(`message.${ownerField}=:ownerId`, { ownerId })
      .andWhere(`(${size}) <= :budget`, { budget })
      .getOne();
    if (message) return message;
    const exists = await this.messageRepo.count({ where: { id: messageId, [ownerField]: ownerId } });
    if (!exists) throw new NotFoundException('MESSAGE_NOT_IN_CONVERSATION');
    throw new Error(budget === 262144 ? 'MESSAGE_DETAIL_REQUIRES_PAGING' : 'MESSAGE_EXPORT_PAYLOAD_BUDGET');
  }

  async countUserMessages(conversationId: UUID, excludedMessageId?: UUID): Promise<number> {
    const query = this.messageRepo
      .createQueryBuilder('message')
      .where('message.conversationId = :conversationId', { conversationId })
      .andWhere('message.role = :role', { role: MessageRole.USER });
    if (excludedMessageId) query.andWhere('message.id != :excludedMessageId', { excludedMessageId });
    return query.getCount();
  }

  async hasSupersededMessages(conversationId: UUID, messageIds: string[]): Promise<boolean> {
    for (let offset = 0; offset < messageIds.length; offset += 500) {
      const found = await this.messageRepo
        .createQueryBuilder('message')
        .where('message.conversationId = :conversationId', { conversationId })
        .andWhere('message.id IN (:...ids)', { ids: messageIds.slice(offset, offset + 500) })
        .andWhere('(message.supersededAt IS NOT NULL OR message.contextExclusionReason = :reason)', { reason: 'superseded_by_revision' })
        .getCount();
      if (found) return true;
    }
    return false;
  }

  async findContextMessageById(id: UUID, owner: ContextSourceOwner): Promise<MessageEntity> {
    return runSerializedManagerTransaction(this.messageRepo.manager, async (manager) =>
      owner.hydrate(
        async () => {
          const fields = this.messageRepo.metadata.columns
            .map((column) => `COALESCE(length(CAST("${column.databaseName.replaceAll('"', '""')}" AS BLOB)),0)`)
            .join(' + ');
          const [row] = await manager.query(`SELECT COUNT(*) rows,COALESCE(SUM(${fields}),0) bytes FROM message_entity WHERE id=?`, [id]);
          return { rows: Number(row.rows), bytes: Number(row.bytes) };
        },
        async () => {
          const row = await manager.getRepository(MessageEntity).findOneBy({ id });
          if (!row) throw new NotFoundException(`Message not found: ${id}`);
          return row;
        },
      ),
    );
  }

  async hasConversationMessages(conversationId: UUID): Promise<boolean> {
    return this.messageRepo.exists({ where: { conversationId } });
  }

  async hasActiveContextMessage(conversationId: UUID, messageId: UUID): Promise<boolean> {
    return (await this.messageRepo.count({ where: { conversationId, id: messageId, contextExcluded: false } })) > 0;
  }

  async findCanonicalHistoryByConversationId(conversationId: UUID, owner: ContextSourceOwner): Promise<MessageEntity[]> {
    return this.readBoundedConversationSource(conversationId, 'canonical', owner);
  }

  /** Capacity is checked in SQL before TypeORM JSON hydration. No tail is silently
   * discarded: compaction hooks and ACP receive the entire source or an error. */
  private async readBoundedConversationSource(conversationId: UUID, mode: 'all' | 'active' | 'canonical', owner: ContextSourceOwner): Promise<MessageEntity[]> {
    return runSerializedManagerTransaction(this.messageRepo.manager, async (manager) => {
      const condition =
        mode === 'active'
          ? ' AND contextExcluded = 0'
          : mode === 'canonical'
            ? " AND supersededAt IS NULL AND (contextExclusionReason IS NULL OR contextExclusionReason != 'superseded_by_revision')"
            : '';
      const byteExpression = this.messageRepo.metadata.columns
        .map((column) => `COALESCE(length(CAST("${column.databaseName.replaceAll('"', '""')}" AS BLOB)),0)`)
        .join(' + ');
      return owner.hydrate(
        async () => {
          const [inventory] = await manager.query(
            `SELECT COUNT(*) rows, COALESCE(SUM(${byteExpression}),0) bytes FROM message_entity WHERE conversationId=?${condition}`,
            [conversationId],
          );
          return { rows: Number(inventory.rows), bytes: Number(inventory.bytes) };
        },
        async () => {
          const query = manager
            .getRepository(MessageEntity)
            .createQueryBuilder('message')
            .where('message.conversationId = :conversationId', { conversationId });
          if (mode === 'active') query.andWhere('message.contextExcluded = :excluded', { excluded: false });
          if (mode === 'canonical')
            query
              .andWhere('message.supersededAt IS NULL')
              .andWhere('(message.contextExclusionReason IS NULL OR message.contextExclusionReason != :reason)', { reason: 'superseded_by_revision' });
          const messages = await query.orderBy('message.createdAt', 'ASC').addOrderBy('message.id', 'ASC').getMany();
          return materializeJournalHistory(manager, messages, owner);
        },
      );
    });
  }

  async findHistoryPageByConversationId(
    conversationId: UUID,
    input: { before?: MessageHistoryCursor; limit?: number; search?: string } = {},
    ownerField: 'conversationId' | 'taskId' = 'conversationId',
  ): Promise<MessageHistoryPage> {
    const limit = input.limit ?? 100;
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error('MESSAGE_HISTORY_INVALID_LIMIT');
    const query = this.messageRepo.createQueryBuilder('message').where(`message.${ownerField} = :conversationId`, { conversationId });
    if (input.search) {
      if (input.search.length > 200) throw new Error('MESSAGE_HISTORY_SEARCH_LIMIT');
      const search = '%' + input.search.replace(/[\\%_]/g, (value) => '\\' + value) + '%';
      query.andWhere("(message.content LIKE :search ESCAPE '\\' OR message.input LIKE :search ESCAPE '\\' OR message.output LIKE :search ESCAPE '\\')", {
        search,
      });
    }
    if (input.before) {
      const anchor = await this.messageRepo.findOne({
        where: { id: input.before.id as UUID, [ownerField]: conversationId },
        select: { id: true, createdAt: true },
      });
      if (!anchor || anchor.createdAt.toISOString() !== new Date(input.before.createdAt).toISOString())
        throw new NotFoundException('MESSAGE_HISTORY_CURSOR_MISSING');
      // Compare against the persisted anchor directly, preserving SQLite's datetime encoding.
      query.andWhere(
        `(message.createdAt < (SELECT createdAt FROM message_entity WHERE id = :anchorId) OR (message.createdAt = (SELECT createdAt FROM message_entity WHERE id = :anchorId) AND message.id < :anchorId))`,
        { anchorId: anchor.id },
      );
    }
    // Bound the SQL projection before TypeORM hydrates JSON. Durable detail is separate.
    // Allow rich per-message payloads (think blocks, tool calls, code-mode logs) up to 32 KiB
    // per field in SQL, then enforce the aggregate 512 KiB page budget across the returned rows
    // so short/normal conversations render inline while giant histories stay strictly bounded.
    const largeFields = new Set<string>(MESSAGE_PAYLOAD_FIELDS);
    const maxSingleFieldBytes = 32 * 1024;
    const maxPagePayloadBytes = 512 * 1024;
    const selected = this.messageRepo.metadata.columns;
    const size = (name: string) => `COALESCE(length(CAST(message."${name}" AS BLOB)),0)`;
    const heavy = selected.filter((column) => largeFields.has(column.propertyName));
    query.select(
      selected.map((column) => {
        const field = `message."${column.databaseName}"`;
        const fallback = column.propertyName === 'content' ? `'"Conteúdo disponível nos detalhes da mensagem."'` : 'NULL';
        return `${largeFields.has(column.propertyName) ? `CASE WHEN ${size(column.databaseName)} <= ${maxSingleFieldBytes} THEN ${field} ELSE ${fallback} END` : field} AS "${column.propertyName}"`;
      }),
    );
    query.addSelect(heavy.map((column) => size(column.databaseName)).join(' + ') || '0', '__originalBytes');
    query.addSelect(heavy.map((column) => `${size(column.databaseName)} > ${maxSingleFieldBytes}`).join(' OR ') || '0', '__projected');
    const raw = await query
      .orderBy('message.createdAt', 'DESC')
      .addOrderBy('message.id', 'DESC')
      .limit(limit + 1)
      .getRawMany();
    let remainingPageBudget = maxPagePayloadBytes;
    const rows: PresentedHistoryMessage[] = raw.map((row) => {
      const originalBytes = Number(row.__originalBytes ?? 0);
      const sqlProjected = Boolean(row.__projected);
      let budgetProjected = false;
      const hydratedEntries = selected.map((column) => {
        const value = this.messageRepo.manager.connection.driver.prepareHydratedValue(row[column.propertyName], column);
        if (!largeFields.has(column.propertyName) || value == null) return [column.propertyName, value] as const;
        const fieldBytes = Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value), 'utf8');
        if (fieldBytes <= remainingPageBudget) {
          remainingPageBudget -= fieldBytes;
          return [column.propertyName, value] as const;
        }
        budgetProjected = true;
        return [column.propertyName, column.propertyName === 'content' ? 'Conteúdo disponível nos detalhes da mensagem.' : null] as const;
      });
      const message = Object.assign(new MessageEntity(), Object.fromEntries(hydratedEntries)) as PresentedHistoryMessage;
      if (sqlProjected || budgetProjected) message.presentation = { detailAvailable: true, originalBytes, reason: 'page-budget' };
      return message;
    });
    const more = rows.length > limit;
    const messages = rows.slice(0, limit).reverse();
    const oldest = messages[0];
    return { messages, nextCursor: more && oldest ? { createdAt: oldest.createdAt.toISOString(), id: oldest.id } : null };
  }

  async findAssistantByGenerationRunId(runId: string): Promise<MessageEntity | null> {
    return await this.messageRepo.findOne({ where: { generationRunId: runId, role: MessageRole.ASSISTANT }, order: { createdAt: 'DESC' } });
  }

  async findHistoryByTaskId(taskId: UUID): Promise<MessageEntity[]> {
    this.logger.info(`Quering history by task id: ${taskId}`);

    const result = await this.messageRepo.find({
      where: { task: { id: taskId } },
      order: { createdAt: 'ASC', id: 'ASC' },
    });

    this.logger.info(`Result: ${result.length}`);

    return result;
  }

  async findHistoryByConversationId(conversationId: UUID, owner: ContextSourceOwner): Promise<MessageEntity[]> {
    return this.readBoundedConversationSource(conversationId, 'all', owner);
  }

  async findContextHistoryByConversationId(conversationId: UUID, owner: ContextSourceOwner): Promise<MessageEntity[]> {
    return this.readBoundedConversationSource(conversationId, 'active', owner);
  }

  async createUserConversationMessage(
    conversationId: UUID,
    prompt: ParsedUserPrompt[],
    actorUserId?: UUID | null,
    generationRunId?: string,
    authorName?: string | null,
  ): Promise<MessageEntity> {
    this.logger.info(`Creating user conversation message: ${JSON.stringify({ conversationId, parts: prompt.length })}`);

    const acceptedAt = new Date();
    const result = await runSerializedRepositoryWrite(this.messageRepo, () =>
      this.messageRepo.save({
        role: MessageRole.USER,
        actorUserId: actorUserId ?? null,
        authorName: authorName ?? null,
        generationRunId: generationRunId ?? null,
        content: prompt,
        input: this.stringifyPrompt(prompt),
        conversationId: conversationId,
        conversation: { id: conversationId },
        acceptedAt,
        createdAt: acceptedAt,
        lifecycleStatus: 'completed',
      }),
    );
    result.persistedAt = new Date();
    await runSerializedRepositoryWrite(this.messageRepo, () => this.messageRepo.update(result.id, { persistedAt: result.persistedAt }));

    this.logger.info(`Created user conversation message: ${result.id}`);

    return result;
  }

  async createAssistantConversationMessage(
    conversationId: UUID,
    result: AssistantGenerationResult,
    actorUserId?: UUID | null,
    generationRunId?: string,
    interrupted?: InterruptedAssistantPersistence,
  ): Promise<MessageEntity> {
    const normalizedText = this.normalizeAssistantText(result.text);
    const reference = journalTranscriptReferenceFromParts(result.streamParts);
    const anchor = result.journalTranscriptAnchor ?? (interrupted ? { executionId: interrupted.executionId, modelCallId: interrupted.modelCallId } : undefined);
    if (reference && (!anchor?.modelCallId || anchor.executionId !== reference.executionId || reference.ownerKind === 'task'))
      throw new Error('JOURNAL_TRANSCRIPT_ANCHOR_INVALID');
    if (reference && interrupted && (interrupted.executionId !== anchor?.executionId || interrupted.modelCallId !== anchor?.modelCallId))
      throw new Error('JOURNAL_TRANSCRIPT_ANCHOR_INVALID');
    if (interrupted) {
      if (!generationRunId) throw new Error('Interrupted assistant requires a generation owner');
      return runSerializedManagerTransaction(this.messageRepo.manager, async (manager) => {
        const repository = manager.getRepository(MessageEntity);
        // Identity-only reconciliation handles a save that committed before its
        // caller observed failure, without hydrating an existing transcript.
        const existing = await repository.findOne({
          where: [{ id: interrupted.id }, { generationRunId, role: MessageRole.ASSISTANT }],
          select: { id: true, conversationId: true, role: true, generationRunId: true, lifecycleStatus: true },
        });
        if (existing) {
          if (existing.conversationId !== conversationId || existing.role !== MessageRole.ASSISTANT || existing.generationRunId !== generationRunId)
            throw new Error('Interrupted assistant identity owner mismatch');
          if (['completed', 'failed', 'cancelled'].includes(existing.lifecycleStatus)) return existing;
          throw new Error('Interrupted assistant identity is not terminal');
        }
        const at = interrupted.at;
        const saved = await repository.save({
          id: interrupted.id,
          role: MessageRole.ASSISTANT,
          actorUserId: actorUserId ?? null,
          generationRunId,
          content: normalizedText,
          output: normalizedText,
          streamParts: result.streamParts,
          usage: result.usage,
          finishReason: result.finishReason,
          providerMetadata: result.providerMetadata,
          conversationId,
          conversation: { id: conversationId },
          generationStartedAt: this.streamBoundary(result.streamParts, 'first'),
          firstPartAt: this.streamBoundary(result.streamParts, 'first'),
          createdAt: at,
          persistedAt: at,
          completedAt: interrupted.lifecycleStatus === 'completed' ? at : null,
          lifecycleStatus: interrupted.lifecycleStatus,
          failedAt: interrupted.lifecycleStatus === 'failed' ? at : null,
          cancelledAt: interrupted.lifecycleStatus === 'cancelled' ? at : null,
          executionId: interrupted.executionId,
          modelCallId: interrupted.modelCallId,
        });
        if (reference) await preflightMessageJournalReference(manager, { messageId: saved.id, conversationId });
        return saved;
      });
    }
    this.logger.info(
      `Creating assistant conversation message: ${JSON.stringify({ conversationId, textLength: normalizedText.length, streamParts: result.streamParts.length })}`,
    );

    const firstPartAt = this.streamBoundary(result.streamParts, 'first');
    const completedAt = this.streamBoundary(result.streamParts, 'last') ?? new Date();
    const values: DeepPartial<MessageEntity> = {
      role: MessageRole.ASSISTANT,
      actorUserId: actorUserId ?? null,
      generationRunId: generationRunId ?? null,
      content: normalizedText,
      output: normalizedText,
      streamParts: result.streamParts,
      usage: result.usage,
      finishReason: result.finishReason,
      providerMetadata: result.providerMetadata,
      conversationId: conversationId,
      conversation: { id: conversationId },
      generationStartedAt: firstPartAt,
      firstPartAt,
      completedAt,
      createdAt: new Date(),
      lifecycleStatus: 'completed',
      ...(reference ? { executionId: anchor!.executionId, modelCallId: anchor!.modelCallId } : {}),
    };
    const message = reference
      ? await runSerializedManagerTransaction(this.messageRepo.manager, async (manager) => {
          const saved = await manager.getRepository(MessageEntity).save(values);
          await preflightMessageJournalReference(manager, { messageId: saved.id, conversationId });
          return saved;
        })
      : await runSerializedRepositoryWrite(this.messageRepo, () => this.messageRepo.save(values));
    message.persistedAt = new Date();
    await runSerializedRepositoryWrite(this.messageRepo, () => this.messageRepo.update(message.id, { persistedAt: message.persistedAt }));

    this.logger.info(`Message created: ${message.id}`);

    return message;
  }

  async createUserTaskMessage(
    taskId: UUID,
    stepId: UUID | null,
    prompt: ParsedUserPrompt[],
    actorUserId?: UUID | null,
    authorName?: string | null,
  ): Promise<MessageEntity> {
    this.logger.info(`Creating user task message: ${JSON.stringify({ taskId, stepId, parts: prompt.length })}`);

    const acceptedAt = new Date();
    const result = await this.saveTaskMessage(taskId, {
      role: MessageRole.USER,
      actorUserId: actorUserId ?? null,
      authorName: authorName ?? null,
      content: prompt,
      input: this.stringifyPrompt(prompt),
      taskId,
      task: { id: taskId },
      stepId,
      ...(stepId ? { step: { id: stepId } } : {}),
      acceptedAt,
      createdAt: acceptedAt,
      lifecycleStatus: 'completed',
    });
    result.persistedAt = new Date();
    await runSerializedRepositoryWrite(this.messageRepo, () => this.messageRepo.update(result.id, { persistedAt: result.persistedAt }));

    this.logger.info(`Created user task message: ${result.id}`);

    return result;
  }

  async createAssistantTaskMessage(
    taskId: UUID,
    stepId: UUID | null,
    result: AssistantGenerationResult,
    actorUserId?: UUID | null,
    terminal?: InterruptedAssistantPersistence,
  ): Promise<MessageEntity> {
    const normalizedText = this.normalizeAssistantText(result.text);
    const reference = journalTranscriptReferenceFromParts(result.streamParts);
    const anchor = result.journalTranscriptAnchor;
    if (reference && (!anchor?.modelCallId || anchor.executionId !== reference.executionId || reference.ownerKind !== 'task'))
      throw new Error('JOURNAL_TRANSCRIPT_ANCHOR_INVALID');
    if (reference && terminal && (terminal.executionId !== anchor?.executionId || terminal.modelCallId !== anchor?.modelCallId))
      throw new Error('JOURNAL_TRANSCRIPT_ANCHOR_INVALID');
    this.logger.info(
      `Creating assistant task message: ${JSON.stringify({ taskId, stepId, textLength: normalizedText.length, streamParts: result.streamParts.length })}`,
    );

    const firstPartAt = this.streamBoundary(result.streamParts, 'first');
    const completedAt = this.streamBoundary(result.streamParts, 'last') ?? new Date();
    const message = await this.saveTaskMessage(
      taskId,
      {
        role: MessageRole.ASSISTANT,
        actorUserId: actorUserId ?? null,
        content: normalizedText,
        output: normalizedText,
        streamParts: result.streamParts,
        usage: result.usage,
        finishReason: result.finishReason,
        providerMetadata: result.providerMetadata,
        taskId,
        task: { id: taskId },
        stepId,
        ...(stepId ? { step: { id: stepId } } : {}),
        generationStartedAt: firstPartAt,
        firstPartAt,
        completedAt,
        createdAt: new Date(),
        lifecycleStatus: 'completed',
        ...(reference ? { executionId: anchor!.executionId, modelCallId: anchor!.modelCallId } : {}),
        ...(terminal
          ? {
              id: terminal.id,
              executionId: terminal.executionId,
              modelCallId: terminal.modelCallId,
              lifecycleStatus: terminal.lifecycleStatus,
              createdAt: terminal.at,
              persistedAt: terminal.at,
              completedAt: terminal.lifecycleStatus === 'completed' ? terminal.at : null,
              failedAt: terminal.lifecycleStatus === 'failed' ? terminal.at : null,
              cancelledAt: terminal.lifecycleStatus === 'cancelled' ? terminal.at : null,
            }
          : {}),
      },
      terminal,
    );
    message.persistedAt = new Date();
    await runSerializedRepositoryWrite(this.messageRepo, () => this.messageRepo.update(message.id, { persistedAt: message.persistedAt }));

    this.logger.info(`Message created: ${message.id}`);

    return message;
  }

  async updateMessage(id: UUID, data: DeepPartial<MessageEntity>): Promise<MessageEntity> {
    this.logger.info(`Updating message: ${id}`);

    if (this.messageRepo.manager) {
      await runSerializedManagerTransaction(this.messageRepo.manager, async (manager) => {
        const repository = manager.getRepository(MessageEntity);
        const existing = await repository.findOne({ where: { id } });
        if (!existing) throw new NotFoundException(`Message not found: ${id}`);
        const taskIds = new Set([existing.taskId, data.taskId, data.task?.id].filter((value): value is UUID => !!value));
        for (const taskId of taskIds) await assertHistoryDiagnosticWriteAllowed(manager, taskId);
        await repository.update(id, data as QueryDeepPartialEntity<MessageEntity>);
      });
    } else {
      await this.findById(id);
      await runSerializedRepositoryWrite(this.messageRepo, () => this.messageRepo.update(id, data as QueryDeepPartialEntity<MessageEntity>));
    }

    this.logger.info(`Message updated: ${id}`);

    return await this.findById(id);
  }

  private async saveTaskMessage(taskId: UUID, data: DeepPartial<MessageEntity>, terminal?: InterruptedAssistantPersistence): Promise<MessageEntity> {
    if (!this.messageRepo.manager) {
      if (journalTranscriptReferenceFromParts(data.streamParts)) throw new Error('JOURNAL_TRANSCRIPT_OWNER_MISSING');
      return this.messageRepo.save(data);
    }
    return runSerializedManagerTransaction(this.messageRepo.manager, async (manager) => {
      await assertHistoryDiagnosticWriteAllowed(manager, taskId);
      if (terminal) {
        const existing = await manager
          .getRepository(MessageEntity)
          .findOne({ where: { id: terminal.id }, select: { id: true, taskId: true, stepId: true, role: true, lifecycleStatus: true } });
        if (existing) {
          if (existing.taskId !== taskId || (existing.stepId ?? null) !== (data.stepId ?? null) || existing.role !== MessageRole.ASSISTANT)
            throw new Error('Interrupted task assistant identity owner mismatch');
          if (['completed', 'failed', 'cancelled'].includes(existing.lifecycleStatus)) return existing;
          throw new Error('Interrupted task assistant identity is not terminal');
        }
      }
      const saved = await manager.getRepository(MessageEntity).save(data);
      if (journalTranscriptReferenceFromParts(data.streamParts)) await preflightMessageJournalReference(manager, { messageId: saved.id, taskId });
      return saved;
    });
  }

  async deleteConversationMessagesFrom(message: MessageEntity): Promise<number> {
    if (!message.conversationId) {
      throw new NotFoundException(`Message has no conversation: ${message.id}`);
    }

    this.logger.info(
      `Deleting conversation messages from revision point: ${JSON.stringify({ messageId: message.id, conversationId: message.conversationId })}`,
    );
    const conversationId = message.conversationId;
    const result = await runSerializedRepositoryWrite(this.messageRepo, () =>
      this.messageRepo.update(
        { conversationId, createdAt: MoreThanOrEqual(message.createdAt) },
        {
          contextExcluded: true,
          contextExclusionReason: 'superseded_by_revision',
          contextExcludedAt: new Date(),
          supersededAt: new Date(),
          supersessionReason: `revision_from:${message.id}`,
        },
      ),
    );
    const superseded = result.affected ?? 0;
    this.logger.info(`Superseded conversation messages after revision: ${JSON.stringify({ conversationId: message.conversationId, superseded })}`);
    return superseded;
  }

  async supersedeConversationMessages(ids: UUID[], reason: string, supersessionReason: string): Promise<number> {
    const uniqueIds = [...new Set(ids)];
    if (uniqueIds.length === 0) return 0;
    const now = new Date();
    this.logger.info(`Superseding conversation messages: ${JSON.stringify({ count: uniqueIds.length, reason, supersessionReason })}`);
    const result = await runSerializedRepositoryWrite(this.messageRepo, () =>
      this.messageRepo.update({ id: In(uniqueIds) }, {
        contextExcluded: true,
        contextExclusionReason: reason,
        contextExcludedAt: now,
        supersededAt: now,
        supersessionReason,
      } as QueryDeepPartialEntity<MessageEntity>),
    );
    return result.affected ?? 0;
  }

  async markMessagesExcludedFromContext(ids: UUID[], reason: string): Promise<void> {
    const uniqueIds = [...new Set(ids)];
    if (uniqueIds.length === 0) return;

    this.logger.info(`Marking messages excluded from context: ${JSON.stringify({ count: uniqueIds.length, reason })}`);
    await runSerializedRepositoryWrite(this.messageRepo, () =>
      this.messageRepo.update({ id: In(uniqueIds) }, {
        contextExcluded: true,
        contextExclusionReason: reason,
        contextExcludedAt: new Date(),
      } as QueryDeepPartialEntity<MessageEntity>),
    );
    this.logger.info(`Marked messages excluded from context: ${uniqueIds.length}`);
  }

  private stringifyPrompt(prompt: ParsedUserPrompt[]): string {
    return prompt
      .map((part) => {
        if (part.type === 'text') return part.text;
        return part.textPreview || part.url || part.name || '';
      })
      .join(' ')
      .trim();
  }

  private normalizeAssistantText(text: string): string {
    return text.trim().length > 0 ? text : '';
  }

  private streamBoundary(parts: AssistantGenerationResult['streamParts'], position: 'first' | 'last'): Date | null {
    const candidates = position === 'first' ? parts : [...parts].reverse();
    for (const part of candidates) {
      if (typeof part.occurredAt !== 'string') continue;
      const date = new Date(part.occurredAt);
      if (!Number.isNaN(date.getTime())) return date;
    }
    return null;
  }
}
