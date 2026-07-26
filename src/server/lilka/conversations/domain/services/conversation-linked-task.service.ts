import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';

function taskTitleFromInput(input: string | null | undefined): string | null {
  const trimmed = input?.trim();
  if (!trimmed) return null;
  return trimmed.length > 58 ? `${trimmed.slice(0, 55)}...` : trimmed;
}

function resolveTaskForConversation(conversation: ConversationEntity, tasks: TaskEntity[]): TaskEntity | null {
  const title = conversation.title?.trim();
  if (title) {
    const exact = tasks.find((task) => taskTitleFromInput(task.input) === title);
    if (exact) return exact;

    const titlePrefix = title.endsWith('...') ? title.slice(0, -3) : title;
    const byPrefix = tasks.find((task) => task.input?.trim()?.startsWith(titlePrefix));
    if (byPrefix) return byPrefix;
  }

  const conversationTime = conversation.createdAt?.getTime() ?? Number.NaN;
  const sorted = [...tasks].sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());

  if (Number.isFinite(conversationTime)) {
    const nearMatch = sorted.find((task) => Math.abs(task.createdAt.getTime() - conversationTime) < 5 * 60 * 1000);
    if (nearMatch) return nearMatch;
  }

  return sorted[0] ?? null;
}

@Injectable()
export class ConversationLinkedTaskService {
  constructor(
    private readonly conversationRepository: ConversationRepository,
    @InjectRepository(TaskEntity)
    private readonly taskRepository: Repository<TaskEntity>,
  ) {}

  async ensureLinkedTask(conversation: ConversationEntity): Promise<ConversationEntity> {
    if (conversation.kind !== ConversationKind.AGENCY || conversation.linkedTaskId || !conversation.targetId) {
      return conversation;
    }

    const tasks = await this.taskRepository.find({
      where: { agencyId: conversation.targetId },
      order: { createdAt: 'DESC' },
    });
    const matched = resolveTaskForConversation(conversation, tasks);
    if (!matched) return conversation;

    return this.conversationRepository.updateConversation(conversation.id as UUID, { linkedTaskId: matched.id });
  }
}
