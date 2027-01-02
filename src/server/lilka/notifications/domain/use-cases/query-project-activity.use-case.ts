import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { ConversationRunSettlementBus } from '@/server/shared/modules/runtime/conversation-run-settlement.bus';
import type { UUID } from '@/server/shared/types/uuid';
import { NotificationRepository } from '../repositories/notification.repository';

export interface ProjectActivitySummary {
  projectId: string;
  runningConversations: number;
  runningTasks: number;
  unreadCount: number;
}

export interface ProjectActivityResponse {
  unreadTotal: number;
  projects: ProjectActivitySummary[];
}

@Injectable()
export class QueryProjectActivityUseCase {
  constructor(
    private readonly repository: NotificationRepository,
    @Optional() private readonly settlementBus?: ConversationRunSettlementBus,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
  ) {}

  async execute(): Promise<ProjectActivityResponse> {
    const [unreadTotal, unreadByProject, runningConversationsByProject, runningTasksByProject] = await Promise.all([
      this.repository.countUnread(),
      this.repository.countUnreadByProject(),
      this.countRunningConversationsByProject(),
      this.countRunningTasksByProject(),
    ]);

    const byProject = new Map<string, ProjectActivitySummary>();
    const ensure = (projectId: string): ProjectActivitySummary => {
      let entry = byProject.get(projectId);
      if (!entry) {
        entry = { projectId, runningConversations: 0, runningTasks: 0, unreadCount: 0 };
        byProject.set(projectId, entry);
      }
      return entry;
    };

    for (const row of unreadByProject) ensure(row.projectId).unreadCount = row.count;
    for (const [projectId, count] of runningConversationsByProject) ensure(projectId).runningConversations = count;
    for (const [projectId, count] of runningTasksByProject) ensure(projectId).runningTasks = count;

    return {
      unreadTotal,
      projects: [...byProject.values()],
    };
  }

  private async countRunningConversationsByProject(): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    const activeIds = this.settlementBus?.getActiveConversationIds() ?? [];
    if (activeIds.length === 0 || !this.dataSource?.hasMetadata(ConversationEntity)) return counts;

    const conversations = await this.dataSource.getRepository(ConversationEntity).find({
      select: ['id', 'projectId', 'parentConversationId', 'isSubagent'],
      where: { id: In(activeIds as UUID[]) },
    });

    for (const conversation of conversations) {
      if (!conversation.projectId) continue;
      if (conversation.parentConversationId && conversation.isSubagent) continue;
      counts.set(conversation.projectId, (counts.get(conversation.projectId) ?? 0) + 1);
    }
    return counts;
  }

  private async countRunningTasksByProject(): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (!this.dataSource?.hasMetadata(TaskEntity)) return counts;

    const rows = await this.dataSource
      .getRepository(TaskEntity)
      .createQueryBuilder('task')
      .leftJoin('task.agency', 'agency')
      .select('COALESCE(task.projectId, agency.projectId)', 'projectId')
      .addSelect('COUNT(*)', 'count')
      .where('task.status = :status', { status: TaskStatus.RUNNING })
      .andWhere('COALESCE(task.projectId, agency.projectId) IS NOT NULL')
      .groupBy('COALESCE(task.projectId, agency.projectId)')
      .getRawMany<{ projectId: string; count: string | number }>();

    for (const row of rows) {
      if (typeof row.projectId === 'string' && row.projectId.trim()) {
        counts.set(row.projectId, Number(row.count) || 0);
      }
    }
    return counts;
  }
}
