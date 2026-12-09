import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, MoreThanOrEqual, type Repository } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import type { UUID } from '@/server/shared/types/uuid';

type SearchMode = 'or' | 'and';
type ToolScope = { projectId: string | null; conversationId?: string | null };

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function visibleMessageText(content: MessageEntity['content']): string {
  if (typeof content === 'string') return content;
  return content
    .flatMap((part) => {
      if (!part || typeof part !== 'object') return [];
      const record = part as unknown as Record<string, unknown>;
      return [record.text, record.content, record.output].filter((value): value is string => typeof value === 'string').join(' ');
    })
    .join(' ');
}

function editDistanceAtMostOne(left: string, right: string): boolean {
  if (left === right) return true;
  if (Math.abs(left.length - right.length) > 1) return false;
  if (left.length === right.length) {
    const differences = Array.from({ length: left.length }, (_, index) => index).filter((index) => left[index] !== right[index]);
    if (
      differences.length === 2 &&
      differences[1] === differences[0] + 1 &&
      left[differences[0]] === right[differences[1]] &&
      left[differences[1]] === right[differences[0]]
    )
      return true;
  }
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    let rowMinimum = current[0];
    for (let column = 1; column <= right.length; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      current[column] = Math.min(current[column - 1] + 1, previous[column] + 1, previous[column - 1] + cost);
      rowMinimum = Math.min(rowMinimum, current[column]);
    }
    if (rowMinimum > 1) return false;
    previous = current;
  }
  return previous[right.length] <= 1;
}

function termMatches(term: string, text: string): boolean {
  if (text.includes(term)) return true;
  if (term.length < 4) return false;
  return Array.from(new Set(text.split(' '))).some((token) => token.length >= 3 && editDistanceAtMostOne(term, token));
}

function safeSnippet(text: string, term: string, maxLength = 280): string {
  const normalized = normalizeSearchText(text);
  const index = normalized.indexOf(term);
  if (index < 0) return text.slice(0, maxLength);
  const start = Math.max(0, index - 80);
  return text.slice(start, start + maxLength);
}

/** `conversations` capability: listing, ranked search, message paging and cross-conversation sends. */
@Injectable()
export class DotAgentsConversationCapabilityService {
  constructor(
    @InjectRepository(ConversationEntity) private readonly conversationRepo: Repository<ConversationEntity>,
    @InjectRepository(MessageEntity) private readonly messageRepo: Repository<MessageEntity>,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  build(): Record<string, unknown> {
    return {
      listRecent: (input: Record<string, unknown>, projectId: string | null) => this.listRecent(input, projectId),
      search: (input: Record<string, unknown>, projectId: string | null) => this.search(input, projectId),
      readMessages: (input: Record<string, unknown>, projectId: string | null) => this.readMessages(input, projectId),
      sendMessage: (input: Record<string, unknown>, projectId: string | null, sourceConversationId: string | null) =>
        this.sendMessage(input, projectId, sourceConversationId),
      renameCurrent: (title: string, conversationId: string | null, projectId: string | null) => this.renameCurrent(title, conversationId, projectId),
      updateTitle: (conversationId: string, title: string, projectId: string | null) => this.updateTitle(conversationId, title, projectId),
    };
  }

  private activeProjectId(value: string | null): UUID {
    if (!value) throw new Error('Conversation history is unavailable without an active project');
    return value as UUID;
  }

  private async listRecent(input: Record<string, unknown>, projectId: string | null) {
    const take = Math.min(typeof input.limit === 'number' ? input.limit : 20, 50);
    const sinceDate = typeof input.since === 'string' ? new Date(input.since) : new Date(Date.now() - 24 * 60 * 60 * 1000);
    const conversations = await this.conversationRepo.find({
      where: { projectId: this.activeProjectId(projectId), updatedAt: MoreThanOrEqual(sinceDate) },
      order: { updatedAt: 'DESC' },
      take,
    });
    return {
      success: true,
      entity: 'conversations',
      action: 'listed',
      count: conversations.length,
      conversations: conversations.map((conversation) => ({
        id: conversation.id,
        title: conversation.title,
        kind: conversation.kind,
        surface: conversation.surface,
        targetName: conversation.targetName,
        projectId: conversation.projectId,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
      })),
    };
  }

  private async search(input: Record<string, unknown>, projectId: string | null) {
    const activeProjectId = this.activeProjectId(projectId);
    const take = Math.min(Math.max(Math.trunc(Number(input.limit ?? 20)), 1), 50);
    const skip = Math.max(Math.trunc(Number(input.offset ?? 0)), 0);
    const providedTerms = Array.isArray(input.terms) ? input.terms.map(String) : [];
    const rawTerms = providedTerms.length ? providedTerms : String(input.query ?? '').split('|');
    const normalizedTerms = Array.from(new Set(rawTerms.map((term) => normalizeSearchText(term)).filter(Boolean))).slice(0, 12);
    if (!normalizedTerms.length) throw new Error('At least one non-empty search term is required');
    if (normalizedTerms.join(' ').length > 500) throw new Error('Search terms must contain at most 500 normalized characters');

    const builder = this.conversationRepo.createQueryBuilder('conversation').where('conversation.projectId = :projectId', { projectId: activeProjectId });
    if (input.includeArchived !== true) builder.andWhere('conversation.archived = false');
    if (typeof input.from === 'string') builder.andWhere('conversation.updatedAt >= :from', { from: new Date(input.from) });
    if (typeof input.to === 'string') builder.andWhere('conversation.updatedAt <= :to', { to: new Date(input.to) });
    const candidates = await builder.orderBy('conversation.updatedAt', 'DESC').addOrderBy('conversation.id', 'ASC').getMany();
    const searchMode: SearchMode = input.mode === 'and' ? 'and' : 'or';
    const ranked: Array<{ conversation: ConversationEntity; score: number; matchedTerms: string[]; matchMessageId: string | null; snippet: string }> = [];
    for (let start = 0; start < candidates.length; start += 100) {
      const batch = candidates.slice(start, start + 100);
      const candidateIds = batch.map((conversation) => conversation.id);
      const messages = candidateIds.length
        ? await this.messageRepo.find({
            where: { conversationId: In(candidateIds), contextExcluded: false, supersededAt: IsNull() },
            select: { id: true, conversationId: true, content: true, createdAt: true },
            order: { createdAt: 'ASC', id: 'ASC' },
          })
        : [];
      const messagesByConversation = new Map<string, MessageEntity[]>();
      for (const message of messages) {
        if (!message.conversationId) continue;
        const bucket = messagesByConversation.get(message.conversationId) ?? [];
        bucket.push(message);
        messagesByConversation.set(message.conversationId, bucket);
      }
      for (const conversation of batch) {
        const title = normalizeSearchText(conversation.title);
        const conversationMessages = messagesByConversation.get(conversation.id) ?? [];
        const matchedTerms = normalizedTerms.filter(
          (term) =>
            termMatches(term, title) ||
            conversationMessages.some((message) => termMatches(term, normalizeSearchText(visibleMessageText(message.content)))),
        );
        const matches = searchMode === 'and' ? matchedTerms.length === normalizedTerms.length : matchedTerms.length > 0;
        if (!matches) continue;
        const matchingMessage = conversationMessages.find((message) =>
          matchedTerms.some((term) => termMatches(term, normalizeSearchText(visibleMessageText(message.content)))),
        );
        const titleHits = matchedTerms.filter((term) => termMatches(term, title)).length;
        ranked.push({
          conversation,
          score: titleHits * 100 + matchedTerms.length * 10 + (matchingMessage ? 1 : 0),
          matchedTerms,
          matchMessageId: matchingMessage?.id ?? null,
          snippet: matchingMessage
            ? safeSnippet(visibleMessageText(matchingMessage.content), matchedTerms[0] ?? '')
            : safeSnippet(conversation.title, matchedTerms[0] ?? ''),
        });
      }
    }
    ranked.sort(
      (left, right) =>
        right.score - left.score ||
        right.conversation.updatedAt.getTime() - left.conversation.updatedAt.getTime() ||
        left.conversation.id.localeCompare(right.conversation.id),
    );
    const total = ranked.length;
    const page = ranked.slice(skip, skip + take);
    return {
      success: true,
      entity: 'conversations',
      action: 'searched',
      total,
      offset: skip,
      limit: take,
      hasMore: skip + page.length < total,
      query: { terms: normalizedTerms, mode: searchMode },
      conversations: page.map(({ conversation, score, matchedTerms, matchMessageId, snippet }) => ({
        id: conversation.id,
        title: conversation.title,
        kind: conversation.kind,
        surface: conversation.surface,
        targetName: conversation.targetName,
        projectId: conversation.projectId,
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
        score,
        matchedTerms,
        matchMessageId,
        snippet,
      })),
    };
  }

  private async readMessages(input: Record<string, unknown>, projectId: string | null) {
    const take = Math.min(Math.max(Math.trunc(Number(input.limit ?? 50)), 1), 100);
    const messageId = typeof input.messageId === 'string' ? input.messageId : undefined;
    const skip = messageId ? 0 : Math.max(Math.trunc(Number(input.cursor ?? 0)), 0);
    const contentOffset = typeof input.contentOffset === 'number' ? input.contentOffset : undefined;
    if (contentOffset !== undefined && (!messageId || !Number.isSafeInteger(contentOffset) || contentOffset < 0))
      throw new Error('contentOffset must be a non-negative integer and requires messageId');
    const textOffset = contentOffset ?? 0;
    const activeProjectId = this.activeProjectId(projectId);
    const conversationId = String(input.conversationId ?? '');
    const conversation = await this.conversationRepo.findOne({ where: { id: conversationId as UUID, projectId: activeProjectId } });
    if (!conversation) throw new Error('Conversation is not accessible from the active project');
    const direction = input.direction === 'oldest' ? 'oldest' : 'latest';
    const [messages, total] = await this.messageRepo.findAndCount({
      where: { conversationId: conversationId as UUID, ...(messageId ? { id: messageId as UUID } : {}), contextExcluded: false, supersededAt: IsNull() },
      order: { createdAt: direction === 'oldest' ? 'ASC' : 'DESC', id: direction === 'oldest' ? 'ASC' : 'DESC' },
      skip,
      take,
    });
    if (direction !== 'oldest') messages.reverse();
    return {
      success: true,
      entity: 'messages',
      action: 'listed',
      count: messages.length,
      total,
      cursor: skip,
      nextCursor: skip + messages.length < total ? skip + messages.length : null,
      hasMore: skip + messages.length < total,
      conversationId,
      messages: messages.map((message) => {
        const text = visibleMessageText(message.content);
        const nextContentOffset = textOffset + 4000 < text.length ? textOffset + 4000 : null;
        return {
          id: message.id,
          role: message.role,
          content: text.slice(textOffset, textOffset + 4000),
          contentLength: text.length,
          contentOffset: textOffset,
          nextContentOffset,
          truncated: textOffset > 0 || nextContentOffset !== null,
          createdAt: message.createdAt,
        };
      }),
    };
  }

  private async sendMessage(input: Record<string, unknown>, projectId: string | null, sourceConversationId: string | null) {
    const activeProjectId = this.activeProjectId(projectId);
    const prompt = String(input.message ?? '').trim();
    if (!prompt) throw new Error('Message must not be empty');
    if (!sourceConversationId) throw new Error('There is no active conversation to send from');
    const source = await this.conversationRepo.findOne({ where: { id: sourceConversationId as UUID, projectId: activeProjectId } });
    if (!source) throw new Error('Source conversation was not found in the active project');
    const conversation = await this.conversationRepo.findOne({ where: { id: String(input.conversationId ?? '') as UUID, projectId: activeProjectId } });
    if (!conversation) throw new Error(`Conversation ${String(input.conversationId)} was not found in the active project`);
    if (!conversation.targetId) throw new Error(`Conversation ${String(input.conversationId)} has no bound agent`);
    if (!this.moduleRef) throw new Error('Conversation generation is unavailable');
    const runs = this.moduleRef.get(ConversationGenerationRunService, { strict: false });
    const conversationMessage = {
      sourceConversationId: source.id,
      sourceConversationTitle: source.title?.trim() || source.id,
      targetConversationId: conversation.id,
      targetConversationTitle: conversation.title?.trim() || conversation.id,
      message: prompt,
    };
    const run = await runs.start({
      conversationId: conversation.id as UUID,
      agentId: conversation.targetId,
      userPrompt: prompt,
      conversationMessage,
      projectId: activeProjectId,
      lifecycleTrigger: 'manual',
    });
    return {
      success: true,
      entity: 'conversation',
      action: 'message_sent',
      id: conversation.id,
      runId: run.runId,
      status: run.status,
      title: conversation.title,
      conversationMessage,
    };
  }

  private async renameCurrent(title: string, conversationId: string | null, projectId: string | null) {
    if (!conversationId) throw new Error('There is no active conversation to rename');
    return this.updateTitle(conversationId, title, projectId);
  }

  private async updateTitle(conversationId: string, title: string, projectId: string | null) {
    const normalizedTitle = title.trim().replace(/\s+/g, ' ');
    if (!normalizedTitle || normalizedTitle.length > 120) throw new Error('Conversation title must contain between 1 and 120 characters');
    const activeProjectId = this.activeProjectId(projectId);
    const conversation = await this.conversationRepo.findOne({ where: { id: conversationId as UUID, projectId: activeProjectId } });
    if (!conversation) throw new Error('Conversation is not accessible from the active project');
    await this.conversationRepo.update({ id: conversation.id, projectId: activeProjectId }, { title: normalizedTitle });
    return { success: true, entity: 'conversation', action: 'title-updated', id: conversation.id, name: normalizedTitle };
  }
}
