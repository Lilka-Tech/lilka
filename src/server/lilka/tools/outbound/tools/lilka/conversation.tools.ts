import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { MoreThanOrEqual, Repository } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import type { UUID } from '@/server/shared/types/uuid';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';

export const CONVERSATION_WORKSPACE_TOOL_NAMES = [
  'list_recent_conversations',
  'search_conversations',
  'read_conversation_messages',
  'rename_current_conversation',
  'update_conversation_title',
] as const;

@Injectable()
export class ConversationTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
    @InjectRepository(MessageEntity)
    private readonly messageRepo: Repository<MessageEntity>,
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
                lastMemoryExtractionAt: c.lastMemoryExtractionAt,
              })),
            },
          });
        },
      },
      {
        name: 'search_conversations',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Search accessible conversation metadata in one exact active project. Read messages with a second explicit call.',
        parametersSchema: {
          type: 'object',
          properties: {
            projectId: { type: 'string', description: 'Required active project UUID.' },
            query: { type: 'string', description: 'Text matched against title and persisted messages.' },
            from: { type: 'string', description: 'Optional inclusive ISO date.' },
            to: { type: 'string', description: 'Optional inclusive ISO date.' },
            offset: { type: 'number', description: 'Pagination offset, default 0.' },
            limit: { type: 'number', description: 'Page size, default 20, max 50.' },
          },
          required: ['projectId', 'query'],
        },
        execute: async ({
          query,
          from,
          to,
          offset,
          limit,
          __activeProjectId,
        }: {
          projectId: string;
          query: string;
          from?: string;
          to?: string;
          offset?: number;
          limit?: number;
          __activeProjectId?: string | null;
        }) => {
          const projectId = this.activeProjectId(__activeProjectId);
          const take = Math.min(Math.max(limit ?? 20, 1), 50);
          const skip = Math.max(offset ?? 0, 0);
          const builder = this.conversationRepo
            .createQueryBuilder('conversation')
            .leftJoin('message_entity', 'message', 'message.conversationId = conversation.id')
            .where('conversation.projectId = :projectId', { projectId })
            .andWhere('(LOWER(conversation.title) LIKE LOWER(:query) OR LOWER(CAST(message.content AS TEXT)) LIKE LOWER(:query))', { query: `%${query}%` });
          if (from) builder.andWhere('conversation.updatedAt >= :from', { from: new Date(from) });
          if (to) builder.andWhere('conversation.updatedAt <= :to', { to: new Date(to) });
          const [conversations, total] = await builder.distinct(true).orderBy('conversation.updatedAt', 'DESC').skip(skip).take(take).getManyAndCount();
          return WorkspaceToolResultHelper.build('conversations', 'searched', {
            extra: {
              total,
              offset: skip,
              limit: take,
              hasMore: skip + conversations.length < total,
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
            },
          });
        },
      },
      {
        name: 'read_conversation_messages',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Read messages of a conversation by ID, ordered chronologically.',
        parametersSchema: {
          type: 'object',
          properties: {
            conversationId: { type: 'string', description: 'The conversation UUID.' },
            projectId: { type: 'string', description: 'Required active project UUID used for access validation.' },
            limit: { type: 'number', description: 'Max messages to return (default 50, max 100).' },
          },
          required: ['conversationId', 'projectId'],
        },
        execute: async ({
          conversationId,
          limit,
          __activeProjectId,
        }: {
          conversationId: string;
          projectId: string;
          limit?: number;
          __activeProjectId?: string | null;
        }) => {
          const take = Math.min(limit ?? 50, 100);
          const projectId = this.activeProjectId(__activeProjectId);

          const conversation = await this.conversationRepo.findOne({ where: { id: conversationId as UUID, projectId } });
          if (!conversation) throw new Error('Conversation is not accessible from the active project');

          const messages = await this.messageRepo.find({
            where: { conversationId: conversationId as UUID },
            order: { createdAt: 'ASC' },
            take,
          });

          return WorkspaceToolResultHelper.build('messages', 'listed', {
            extra: {
              count: messages.length,
              conversationId,
              messages: messages.map((m) => ({
                id: m.id,
                role: m.role,
                content: m.content?.slice(0, 2000) ?? null,
                createdAt: m.createdAt,
              })),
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
        execute: async ({
          conversationId,
          title,
          __activeProjectId,
        }: {
          conversationId: string;
          title: string;
          __activeProjectId?: string | null;
        }) => {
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
