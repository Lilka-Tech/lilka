import type { GoalEntity, GoalExecutorType, GoalIterationRecord, GoalStatus } from '../entities/goal.entity';

export const MIN_GOAL_ITERATIONS = 1;
export const MAX_GOAL_ITERATIONS = 20;

export type CreateGoalInput = {
  title: string;
  objective: string;
  successCriteria?: string | null;
  stopConditions?: string | null;
  maxIterations: number;
  executorType: GoalExecutorType;
  agentId?: string | null;
  agencyId?: string | null;
  context?: { currentPath?: string } | null;
  autoStart?: boolean;
};

export type CreateGoalPayload = Omit<CreateGoalInput, 'autoStart'> & {
  status?: GoalStatus;
  iterationCount?: number;
  currentTaskId?: string | null;
  lastTaskId?: string | null;
  summary?: string | null;
  lastDecisionReason?: string | null;
  iterations?: GoalIterationRecord[] | null;
};

export type UpdateGoalPayload = Partial<
  Pick<
    GoalEntity,
    | 'title'
    | 'objective'
    | 'successCriteria'
    | 'stopConditions'
    | 'maxIterations'
    | 'iterationCount'
    | 'status'
    | 'executorType'
    | 'agentId'
    | 'agencyId'
    | 'currentTaskId'
    | 'lastTaskId'
    | 'summary'
    | 'lastDecisionReason'
    | 'iterations'
    | 'context'
  >
> & { id: string };

export type GoalDecision = {
  decision: 'continue' | 'complete' | 'blocked' | 'failed';
  reason: string;
  summary?: string | null;
};
