import type { GoalEntity, GoalStatus } from '../entities/goal.entity';
import type { CreateGoalPayload, UpdateGoalPayload } from '../types/goal.types';

export abstract class GoalRepository {
  abstract findAll(filter?: { status?: GoalStatus }): Promise<GoalEntity[]>;
  abstract findById(id: string): Promise<GoalEntity | null>;
  abstract findByConversationId(conversationId: string): Promise<GoalEntity | null>;
  abstract findRunnable(): Promise<GoalEntity[]>;
  abstract create(input: CreateGoalPayload): Promise<GoalEntity>;
  abstract update(input: UpdateGoalPayload): Promise<GoalEntity | null>;
}
