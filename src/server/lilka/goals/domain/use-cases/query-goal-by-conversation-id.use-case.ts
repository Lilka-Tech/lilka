import { Injectable } from '@nestjs/common';
import type { GoalEntity } from '../entities/goal.entity';
import { GoalRepository } from '../repositories/goal.repository';

@Injectable()
export class QueryGoalByConversationIdUseCase {
  constructor(private readonly goalRepository: GoalRepository) {}

  async execute(conversationId: string): Promise<GoalEntity | null> {
    return this.goalRepository.findByConversationId(conversationId);
  }
}
