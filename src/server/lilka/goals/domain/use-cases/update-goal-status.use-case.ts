import { Injectable } from '@nestjs/common';
import { GoalContextService } from '../services/goal-context.service';
import { GoalContinuationService } from '../services/goal-continuation.service';
import { GoalFileService } from '../services/goal-file.service';
import { type GoalDocument, type GoalStatus, GoalStatusSchema } from '../types/goal.types';

const STATUS_REASONS: Partial<Record<GoalStatus, string>> = {
  paused: 'user-paused',
  stopped: 'user-stopped',
  blocked: 'user-blocked',
};

@Injectable()
export class UpdateGoalStatusUseCase {
  constructor(
    private readonly contexts: GoalContextService,
    private readonly goals: GoalFileService,
    private readonly continuation: GoalContinuationService,
  ) {}

  async execute(input: { conversationId: string; status: GoalStatus; evidence?: string | null; reason?: string | null }): Promise<GoalDocument | null> {
    const status = GoalStatusSchema.parse(input.status);
    const context = await this.contexts.resolve(input.conversationId);
    const updated = await this.goals.updateStatus({
      project: context.project,
      conversationId: input.conversationId,
      status,
      reason: input.reason ?? STATUS_REASONS[status] ?? null,
      evidence: input.evidence ?? null,
    });
    if (updated?.status === 'active') this.continuation.resumeIfIdle(input.conversationId);
    return updated;
  }
}
