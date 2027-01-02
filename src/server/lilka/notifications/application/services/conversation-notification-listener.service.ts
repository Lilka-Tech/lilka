import { Injectable, type OnModuleDestroy, type OnModuleInit, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import {
  type ConversationRunAttentionEvent,
  type ConversationRunSettlement,
  ConversationRunSettlementBus,
} from '@/server/shared/modules/runtime/conversation-run-settlement.bus';
import type { UUID } from '@/server/shared/types/uuid';
import { NotificationRepository } from '../../domain/repositories/notification.repository';
import { ActiveNotificationContextService } from '../../domain/services/active-notification-context.service';
import { CreateNotificationUseCase } from '../../domain/use-cases/create-notification.use-case';

const SUMMARY_MAX_LEN = 180;

function truncateSummary(value: string): string {
  const collapsed = value.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= SUMMARY_MAX_LEN) return collapsed;
  return `${collapsed.slice(0, SUMMARY_MAX_LEN - 1).trimEnd()}…`;
}

function extractMessageText(content: unknown): string | null {
  if (typeof content === 'string') {
    const trimmed = content.trim();
    return trimmed ? truncateSummary(trimmed) : null;
  }
  if (Array.isArray(content)) {
    const texts: string[] = [];
    for (const part of content) {
      if (typeof part === 'string' && part.trim()) {
        texts.push(part.trim());
      } else if (part && typeof part === 'object') {
        const record = part as Record<string, unknown>;
        if (record.type === 'text' && typeof record.text === 'string' && record.text.trim()) {
          texts.push(record.text.trim());
        }
      }
    }
    return texts.length > 0 ? truncateSummary(texts.join(' ')) : null;
  }
  return null;
}

@Injectable()
export class ConversationNotificationListenerService implements OnModuleInit, OnModuleDestroy {
  private unsubscribeSettlement?: () => void;
  private unsubscribeAttention?: () => void;

  constructor(
    private readonly createNotification: CreateNotificationUseCase,
    private readonly repository: NotificationRepository,
    private readonly activeContext: ActiveNotificationContextService,
    @Optional() private readonly settlementBus?: ConversationRunSettlementBus,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
    @Optional() @InjectPinoLogger(ConversationNotificationListenerService.name) private readonly logger?: PinoLogger,
  ) {}

  onModuleInit(): void {
    if (!this.settlementBus) return;
    this.unsubscribeSettlement = this.settlementBus.subscribe((event) => {
      void this.handleRunSettled(event);
    });
    this.unsubscribeAttention = this.settlementBus.subscribeAttention((event) => {
      void this.handleAttentionNeeded(event);
    });
  }

  onModuleDestroy(): void {
    this.unsubscribeSettlement?.();
    this.unsubscribeAttention?.();
  }

  async handleRunSettled(event: ConversationRunSettlement): Promise<void> {
    if (event.status !== 'completed') return;
    if (this.activeContext.isViewingConversation(event.conversationId)) return;

    try {
      const info = await this.loadConversationInfo(event.conversationId);
      if (!info) return;
      if (info.isInternalSubagent) return;

      const exists = await this.repository.existsByRunIdAndType(event.runId, NotificationType.CONVERSATION_REPLY);
      if (exists) return;

      const title = info.title || info.agentName || 'Agent finished';
      await this.createNotification.execute({
        type: NotificationType.CONVERSATION_REPLY,
        title,
        description: info.latestAssistantText,
        metadata: {
          projectId: info.projectId,
          projectName: info.projectName,
          conversationId: event.conversationId,
          runId: event.runId,
          agentName: info.agentName,
        },
      });
    } catch (error) {
      this.logger?.warn(
        `Failed to create conversation reply notification for ${event.conversationId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async handleAttentionNeeded(event: ConversationRunAttentionEvent): Promise<void> {
    if (this.activeContext.isViewingConversation(event.conversationId)) return;

    try {
      const info = await this.loadConversationInfo(event.conversationId);
      if (!info) return;
      if (info.isInternalSubagent) return;

      const title = event.title?.trim() || info.title || info.agentName || 'Needs attention';
      const description = event.description?.trim() ? truncateSummary(event.description) : null;

      await this.createNotification.execute({
        type: NotificationType.NEEDS_ATTENTION,
        title,
        description,
        metadata: {
          projectId: info.projectId,
          projectName: info.projectName,
          conversationId: event.conversationId,
          runId: event.runId,
          requestId: event.requestId ?? null,
          reason: event.reason,
          agentName: info.agentName,
        },
      });
    } catch (error) {
      this.logger?.warn(`Failed to create attention notification for ${event.conversationId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async loadConversationInfo(conversationId: string): Promise<{
    title: string | null;
    projectId: string | null;
    projectName: string | null;
    agentName: string | null;
    isInternalSubagent: boolean;
    latestAssistantText: string | null;
  } | null> {
    if (!this.dataSource?.hasMetadata(ConversationEntity)) return null;

    const conversation = await this.dataSource.getRepository(ConversationEntity).findOne({
      select: ['id', 'title', 'projectId', 'targetName', 'parentConversationId', 'isSubagent'],
      where: { id: conversationId as UUID },
    });
    if (!conversation) return null;

    let projectName: string | null = null;
    if (conversation.projectId && this.dataSource.hasMetadata(ProjectEntity)) {
      const project = await this.dataSource.getRepository(ProjectEntity).findOne({
        select: ['id', 'name'],
        where: { id: conversation.projectId },
      });
      projectName = project?.name ?? null;
    }

    let latestAssistantText: string | null = null;
    if (this.dataSource.hasMetadata(MessageEntity)) {
      const latest = await this.dataSource.getRepository(MessageEntity).findOne({
        select: ['id', 'content', 'role', 'createdAt'],
        where: { conversationId: conversation.id, role: MessageRole.ASSISTANT },
        order: { createdAt: 'DESC' },
      });
      if (latest) latestAssistantText = extractMessageText(latest.content);
    }

    return {
      title: conversation.title?.trim() || null,
      projectId: conversation.projectId ?? null,
      projectName,
      agentName: conversation.targetName?.trim() || null,
      isInternalSubagent: Boolean(conversation.parentConversationId && conversation.isSubagent),
      latestAssistantText,
    };
  }
}
