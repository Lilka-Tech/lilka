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

export const CONVERSATION_WORKSPACE_TOOL_NAMES = ['list_recent_conversations', 'read_conversation_messages'] as const;

@Injectable()
export class ConversationTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
    @InjectRepository(MessageEntity)
    private readonly messageRepo: Repository<MessageEntity>,
  ) {}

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
          },
        },
        execute: async ({ since, limit }: { since?: string; limit?: number }) => {
          const take = Math.min(limit ?? 20, 50);
          const sinceDate = since ? new Date(since) : new Date(Date.now() - 24 * 60 * 60 * 1000);

          const conversations = await this.conversationRepo.find({
            where: { updatedAt: MoreThanOrEqual(sinceDate) },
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
        name: 'read_conversation_messages',
        group: WORKSPACE_TOOL_GROUP,
        description: 'Read messages of a conversation by ID, ordered chronologically.',
        parametersSchema: {
          type: 'object',
          properties: {
            conversationId: { type: 'string', description: 'The conversation UUID.' },
            limit: { type: 'number', description: 'Max messages to return (default 50, max 100).' },
          },
          required: ['conversationId'],
        },
        execute: async ({ conversationId, limit }: { conversationId: string; limit?: number }) => {
          const take = Math.min(limit ?? 50, 100);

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
    ]);
  }
}
