// nestjs-doctor-ignore-file performance/no-unused-providers
import { Injectable } from '@nestjs/common';
import { GoalContextService } from '../services/goal-context.service';
import { GoalFileService } from '../services/goal-file.service';

@Injectable()
export class ClearGoalUseCase {
  constructor(
    private readonly contexts: GoalContextService,
    private readonly goals: GoalFileService,
  ) {}

  async execute(conversationId: string): Promise<boolean> {
    const context = await this.contexts.resolve(conversationId);
    return this.goals.clear(context.project, conversationId);
  }
}
