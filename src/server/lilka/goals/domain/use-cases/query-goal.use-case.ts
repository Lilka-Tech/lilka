import { Injectable } from '@nestjs/common';
import { GoalContextService } from '../services/goal-context.service';
import { GoalFileService } from '../services/goal-file.service';
import type { GoalDocument } from '../types/goal.types';

@Injectable()
export class QueryGoalUseCase {
  constructor(
    private readonly contexts: GoalContextService,
    private readonly goals: GoalFileService,
  ) {}

  async execute(conversationId: string): Promise<GoalDocument | null> {
    const context = await this.contexts.resolve(conversationId);
    return this.goals.read(context.project, conversationId);
  }
}
