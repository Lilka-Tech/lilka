import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { In, IsNull, MoreThanOrEqual, Repository } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import type { UUID } from '@/server/shared/types/uuid';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';

export const CONVERSATION_WORKSPACE_TOOL_NAMES = [
  'list_recent_conversations',
  'search_conversations',
  'read_conversation_messages',
  'send_message_to_conversation',
  'rename_current_conversation',
  'update_conversation_title',
] as const;

type SearchMode = 'or' | 'and';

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
  // Repeated words cannot change a boolean match; compare each token only once.
  return Array.from(new Set(text.split(' '))).some((token) => token.length >= 3 && editDistanceAtMostOne(term, token));
}

function safeSnippet(text: string, term: string, maxLength = 280): string {
  const normalized = normalizeSearchText(text);
  const index = normalized.indexOf(term);
  if (index < 0) return text.slice(0, maxLength);
  const start = Math.max(0, index - 80);
  return text.slice(start, start + maxLength);
}

@Injectable()
export class ConversationTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
    @InjectRepository(MessageEntity)
    private readonly messageRepo: Repository<MessageEntity>,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  private activeProjectId(value?: string | null): UUID {
    if (!value) throw new Error('Conversation history is unavailable without an active project');
    return value as UUID;
  }

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'list_recent_conversations',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Lists conversations with recent activity, ordered by last update time.',
        parametersSchema: {
          type: 'object',
          properties: {
            since: { type: 'string', description: 'ISO date string. Only conversations updated after this date. Defaults to 24h ago.' },
            limit: { type: 'number', description: 'Max results (default 20, max 50).' },
            projectId: { type: 'string', description: 'Required active project UUID.' },
          },
          required: ['projectId'],
        },
        execute: async ({ since, limit, __activeProjectId }: { since?: string; limit?: number; projectId: string; __activeProjectId?: string | null }) => {
          const take = Math.min(limit ?? 20, 50);
          const sinceDate = since ? new Date(since) : new Date(Date.now() - 24 * 60 * 60 * 1000);
          const projectId = this.activeProjectId(__activeProjectId);

          const conversations = await this.conversationRepo.find({
            where: { projectId, updatedAt: MoreThanOrEqual(sinceDate) },
            order: { updatedAt: 'DESC' },
            take,
          });

          return WorkspaceToolResultHelper.build('conversations', 'listed', {
            extra: {
              count: conversations.length,
              conversations: conversations.map((c) => ({
                id: c.id,
                title: c.title,
                kind: c.kind,
                surface: c.surface,
                targetName: c.targetName,
                projectId: c.projectId,
                createdAt: c.createdAt,
                updatedAt: c.updatedAt,
              })),
            },
          });
        },
      },
      {
        name: 'search_conversations',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Search conversations in the active project with ranked OR/AND terms, accent normalization and typo tolerance. Read messages with a second explicit call.',
        parametersSchema: {
          type: 'object',
          properties: {
            projectId: { type: 'string', description: 'Required active project UUID.' },
            query: { type: 'string', description: 'Text matched against title and persisted messages.' },
            terms: {
              type: 'array',
              items: { type: 'string' },
              description: 'Structured search terms. Prefer this over query; query also accepts term1|term2.',
            },
            mode: { type: 'string', enum: ['or', 'and'], description: 'Whether any or all terms must match. Defaults to or.' },
            from: { type: 'string', description: 'Optional inclusive ISO date.' },
            to: { type: 'string', description: 'Optional inclusive ISO date.' },
            offset: { type: 'number', description: 'Pagination offset, default 0.' },
            limit: { type: 'number', description: 'Page size, default 20, max 50.' },
            includeArchived: { type: 'boolean', description: 'Include archived conversations. Default false.' },
          },
          required: ['projectId'],
        },
        execute: async ({
          query,
          terms,
          mode,
          from,
          to,
          offset,
          limit,
          includeArchived,
          __activeProjectId,
        }: {
          projectId: string;
          query?: string;
          terms?: string[];
          mode?: SearchMode;
          from?: string;
          to?: string;
          offset?: number;
          limit?: number;
          includeArchived?: boolean;
          __activeProjectId?: string | null;
        }) => {
          const projectId = this.activeProjectId(__activeProjectId);
          const take = Math.min(Math.max(Math.trunc(limit ?? 20), 1), 50);
          const skip = Math.max(Math.trunc(offset ?? 0), 0);
          const rawTerms = terms?.length ? terms : (query ?? '').split('|');
          const normalizedTerms = Array.from(new Set(rawTerms.map((term) => normalizeSearchText(term)).filter(Boolean))).slice(0, 12);
          if (!normalizedTerms.length) throw new Error('At least one non-empty search term is required');
          if (normalizedTerms.join(' ').length > 500) throw new Error('Search terms must contain at most 500 normalized characters');

          const builder = this.conversationRepo.createQueryBuilder('conversation').where('conversation.projectId = :projectId', { projectId });
          if (!includeArchived) builder.andWhere('conversation.archived = false');
          if (from) builder.andWhere('conversation.updatedAt >= :from', { from: new Date(from) });
          if (to) builder.andWhere('conversation.updatedAt <= :to', { to: new Date(to) });
          const candidates = await builder.orderBy('conversation.updatedAt', 'DESC').addOrderBy('conversation.id', 'ASC').getMany();
          const searchMode: SearchMode = mode === 'and' ? 'and' : 'or';
          const ranked: Array<{ conversation: ConversationEntity; score: number; matchedTerms: string[]; matchMessageId: string | null; snippet: string }> = [];
          // Bound message hydration while searching every conversation in the project.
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
            const batchRanked = batch
              .map((conversation) => {
                const title = normalizeSearchText(conversation.title);
                const conversationMessages = messagesByConversation.get(conversation.id) ?? [];
                const matchedTerms = normalizedTerms.filter(
                  (term) =>
                    termMatches(term, title) ||
                    conversationMessages.some((message) => termMatches(term, normalizeSearchText(visibleMessageText(message.content)))),
                );
                const matches = searchMode === 'and' ? matchedTerms.length === normalizedTerms.length : matchedTerms.length > 0;
                if (!matches) return null;
                const matchingMessage = conversationMessages.find((message) =>
                  matchedTerms.some((term) => termMatches(term, normalizeSearchText(visibleMessageText(message.content)))),
                );
                const titleHits = matchedTerms.filter((term) => termMatches(term, title)).length;
                const score = titleHits * 100 + matchedTerms.length * 10 + (matchingMessage ? 1 : 0);
                return {
                  conversation,
                  score,
                  matchedTerms,
                  matchMessageId: matchingMessage?.id ?? null,
                  snippet: matchingMessage
                    ? safeSnippet(visibleMessageText(matchingMessage.content), matchedTerms[0] ?? '')
                    : safeSnippet(conversation.title, matchedTerms[0] ?? ''),
                };
              })
              .filter((item): item is NonNullable<typeof item> => Boolean(item));
            ranked.push(...batchRanked);
          }
          ranked.sort(
            (left, right) =>
              right.score - left.score ||
              right.conversation.updatedAt.getTime() - left.conversation.updatedAt.getTime() ||
              left.conversation.id.localeCompare(right.conversation.id),
          );
          const total = ranked.length;
          const page = ranked.slice(skip, skip + take);
          return WorkspaceToolResultHelper.build('conversations', 'searched', {
            extra: {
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
            },
          });
        },
      },
      {
        name: 'send_message_to_conversation',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Send a user message to another conversation in the active project and start its bound agent. Returns immediately with the generation run ID; inspect that conversation later for the reply.',
        parametersSchema: {
          type: 'object',
          properties: {
            conversationId: { type: 'string', description: 'Target conversation UUID from list_recent_conversations or search_conversations.' },
            message: { type: 'string', description: 'Message to add to the target conversation and send to its agent.' },
          },
          required: ['conversationId', 'message'],
        },
        execute: async ({
          conversationId,
          message,
          __activeProjectId,
          __activeConversationId,
        }: {
          conversationId: string;
          message: string;
          __activeProjectId?: string | null;
          __activeConversationId?: string | null;
        }) => {
          const projectId = this.activeProjectId(__activeProjectId);
          const prompt = message.trim();
          if (!prompt) throw new Error('Message must not be empty');
          if (!__activeConversationId) throw new Error('There is no active conversation to send from');
          const source = await this.conversationRepo.findOne({ where: { id: __activeConversationId as UUID, projectId } });
          if (!source) throw new Error('Source conversation was not found in the active project');
          const conversation = await this.conversationRepo.findOne({ where: { id: conversationId as UUID, projectId } });
          if (!conversation) throw new Error(`Conversation ${conversationId} was not found in the active project`);
          if (!conversation.targetId) throw new Error(`Conversation ${conversationId} has no bound agent`);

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
            projectId: projectId as UUID,
            lifecycleTrigger: 'manual',
          });
          return WorkspaceToolResultHelper.build('conversation', 'message_sent', {
            id: conversation.id,
            extra: { runId: run.runId, status: run.status, title: conversation.title, conversationMessage },
          });
        },
      },
      {
        name: 'read_conversation_messages',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Read messages in the active project. Page messages with nextCursor; continue truncated text using messageId and nextContentOffset as contentOffset. Defaults to recent messages.',
        parametersSchema: {
          type: 'object',
          properties: {
            conversationId: { type: 'string', description: 'The conversation UUID.' },
            projectId: {
              type: 'string',
              description: 'Legacy optional project hint. Access always uses the active project captured by the server; this value cannot override it.',
            },
            limit: { type: 'number', description: 'Max messages to return (default 50, max 100).' },
            cursor: { type: 'number', description: 'Zero-based page offset.' },
            messageId: { type: 'string', description: 'Read one message inside this conversation, including continued text.' },
            contentOffset: { type: 'number', minimum: 0, description: 'Text offset returned as nextContentOffset; requires messageId.' },
            direction: { type: 'string', enum: ['latest', 'oldest'], description: 'Read newest or oldest messages first. Defaults to latest.' },
          },
          required: ['conversationId'],
        },
        execute: async ({
          conversationId,
          limit,
          cursor,
          messageId,
          contentOffset,
          direction,
          __activeProjectId,
        }: {
          conversationId: string;
          projectId?: string;
          limit?: number;
          cursor?: number;
          messageId?: string;
          contentOffset?: number;
          direction?: 'latest' | 'oldest';
          __activeProjectId?: string | null;
        }) => {
          const take = Math.min(Math.max(Math.trunc(limit ?? 50), 1), 100);
          const skip = messageId ? 0 : Math.max(Math.trunc(cursor ?? 0), 0);
          if (contentOffset !== undefined && (!messageId || !Number.isSafeInteger(contentOffset) || contentOffset < 0))
            throw new Error('contentOffset must be a non-negative integer and requires messageId');
          const textOffset = contentOffset ?? 0;
          const projectId = this.activeProjectId(__activeProjectId);

          const conversation = await this.conversationRepo.findOne({ where: { id: conversationId as UUID, projectId } });
          if (!conversation) throw new Error('Conversation is not accessible from the active project');

          const [messages, total] = await this.messageRepo.findAndCount({
            where: { conversationId: conversationId as UUID, ...(messageId ? { id: messageId as UUID } : {}), contextExcluded: false, supersededAt: IsNull() },
            order: { createdAt: direction === 'oldest' ? 'ASC' : 'DESC', id: direction === 'oldest' ? 'ASC' : 'DESC' },
            skip,
            take,
          });
          if (direction !== 'oldest') messages.reverse();

          return WorkspaceToolResultHelper.build('messages', 'listed', {
            extra: {
              count: messages.length,
              total,
              cursor: skip,
              nextCursor: skip + messages.length < total ? skip + messages.length : null,
              hasMore: skip + messages.length < total,
              conversationId,
              messages: messages.map((m) => {
                const text = visibleMessageText(m.content);
                const nextContentOffset = textOffset + 4000 < text.length ? textOffset + 4000 : null;
                return {
                  id: m.id,
                  role: m.role,
                  content: text.slice(textOffset, textOffset + 4000),
                  contentLength: text.length,
                  contentOffset: textOffset,
                  nextContentOffset,
                  truncated: textOffset > 0 || nextContentOffset !== null,
                  createdAt: m.createdAt,
                };
              }),
            },
          });
        },
      },
      {
        name: 'rename_current_conversation',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Renames the conversation currently being used by the agent.',
        parametersSchema: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Concise conversation title, between 1 and 120 characters.' },
          },
          required: ['title'],
        },
        execute: async ({
          title,
          __activeConversationId,
          __activeProjectId,
        }: {
          title: string;
          __activeConversationId?: string | null;
          __activeProjectId?: string | null;
        }) => {
          if (!__activeConversationId) throw new Error('There is no active conversation to rename');
          return this.updateTitle(__activeConversationId as UUID, title, this.activeProjectId(__activeProjectId));
        },
      },
      {
        name: 'update_conversation_title',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Updates the title of one conversation in the active project.',
        parametersSchema: {
          type: 'object',
          properties: {
            conversationId: { type: 'string', description: 'The conversation UUID.' },
            title: { type: 'string', description: 'Concise conversation title, between 1 and 120 characters.' },
          },
          required: ['conversationId', 'title'],
        },
        execute: async ({ conversationId, title, __activeProjectId }: { conversationId: string; title: string; __activeProjectId?: string | null }) => {
          return this.updateTitle(conversationId as UUID, title, this.activeProjectId(__activeProjectId));
        },
      },
    ]);
  }

  private async updateTitle(conversationId: UUID, title: string, projectId: UUID) {
    const normalizedTitle = title.trim().replace(/\s+/g, ' ');
    if (!normalizedTitle || normalizedTitle.length > 120) throw new Error('Conversation title must contain between 1 and 120 characters');

    const conversation = await this.conversationRepo.findOne({ where: { id: conversationId, projectId } });
    if (!conversation) throw new Error('Conversation is not accessible from the active project');

    await this.conversationRepo.update({ id: conversation.id, projectId }, { title: normalizedTitle });
    return WorkspaceToolResultHelper.build('conversation', 'title-updated', {
      id: conversation.id,
      name: normalizedTitle,
    });
  }
}
