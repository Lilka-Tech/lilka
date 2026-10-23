import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationEntity } from '../entities/conversation.entity';
import { ConversationRepository } from '../repositories/conversation.repository';

function taskTitleFromInput(input: string | null | undefined): string | null {
  const trimmed = input;
  if (!trimmed) return null;
  return trimmed.length > 58 ? `${trimmed.slice(0, 55)}...` : trimmed;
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

    // Match JavaScript trim semantics before projecting a prefix. SQLite trim's
    // default only removes ASCII spaces; task input may start with Unicode whitespace.
    const whitespace =
      '\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';
    const title = conversation.title?.trim();
    const prefix = title?.endsWith('...') ? title.slice(0, -3) : title;
    const inputLimit = 59;
    const time = conversation.createdAt?.getTime() ?? Number.NaN;
    const dateColumn = this.taskRepository.metadata.findColumnWithPropertyName('createdAt')!;
    let fallback: string | undefined;
    let near: string | undefined;
    let prefixMatch: string | undefined;
    let matched: string | undefined;
    let cursor: { id: string; createdAt: string } | undefined;
    while (!matched) {
      const query = this.taskRepository
        .createQueryBuilder('task')
        .select('task.id', 'id')
        .addSelect('task.createdAt', 'createdAt')
        .addSelect('substr(trim(task.input, :whitespace), 1, :inputLimit)', 'input')
        .addSelect('CASE WHEN substr(trim(task.input, :whitespace), 1, length(:prefix)) = :prefix THEN 1 ELSE 0 END', 'prefixMatch')
        .where('task.agencyId = :agencyId', { agencyId: conversation.targetId })
        .setParameters({ whitespace, inputLimit, prefix: prefix ?? '' })
        .orderBy('task.createdAt', 'DESC')
        .addOrderBy('task.id', 'DESC')
        .limit(200);
      if (cursor) query.andWhere('(task.createdAt < :createdAt OR (task.createdAt = :createdAt AND task.id < :id))', cursor);
      const rows = await query.getRawMany<{ id: string; createdAt: string; input: string | null; prefixMatch: number }>();
      if (!rows.length) break;
      for (const task of rows) {
        fallback ??= task.id;
        if (
          !near &&
          Number.isFinite(time) &&
          Math.abs((this.taskRepository.manager.connection.driver.prepareHydratedValue(task.createdAt, dateColumn) as Date).getTime() - time) < 5 * 60 * 1000
        )
          near = task.id;
        if (title && taskTitleFromInput(task.input) === title) {
          matched = task.id;
          break;
        }
        if (title && !prefixMatch && task.prefixMatch === 1) prefixMatch = task.id;
      }
      cursor = rows.at(-1)!;
      if (rows.length < 200) break;
    }
    matched ??= prefixMatch ?? near ?? fallback;
    if (!matched) return conversation;

    return this.conversationRepository.updateConversation(conversation.id as UUID, { linkedTaskId: matched as UUID }, { includeMessages: false });
  }
}
