import { z } from 'zod';
import type { GoalEntity } from '../../domain/entities/goal.entity';
import { MAX_GOAL_ITERATIONS, MIN_GOAL_ITERATIONS } from '../../domain/types/goal.types';

export const GoalStatusSchema = z.enum(['active', 'paused', 'completed', 'failed', 'blocked', 'cancelled']);
export const GoalExecutorTypeSchema = z.enum(['agent', 'agency']);
export const GoalContextSchema = z.object({ currentPath: z.string().optional() }).strict();

export const GoalIterationSchema = z
  .object({
    taskId: z.string(),
    iteration: z.number().int().positive(),
    status: z.enum(['created', 'completed', 'failed', 'cancelled']),
    output: z.string().nullable().optional(),
    decision: z.enum(['continue', 'complete', 'blocked', 'failed']).optional(),
    createdAt: z.string(),
    completedAt: z.string().optional(),
  })
  .strict();

export const GoalResponseSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    objective: z.string(),
    successCriteria: z.string().nullable(),
    stopConditions: z.string().nullable(),
    maxIterations: z.number().int(),
    iterationCount: z.number().int(),
    status: GoalStatusSchema,
    executorType: GoalExecutorTypeSchema,
    agentId: z.string().nullable(),
    agencyId: z.string().nullable(),
    currentTaskId: z.string().nullable(),
    lastTaskId: z.string().nullable(),
    summary: z.string().nullable(),
    lastDecisionReason: z.string().nullable(),
    iterations: z.array(GoalIterationSchema),
    context: GoalContextSchema.nullable(),
    createdAt: z.coerce.date(),
    updatedAt: z.coerce.date(),
  })
  .strict();

export const GoalListResponseSchema = z.array(GoalResponseSchema);

export const QueryGoalsSchema = z.object({ status: GoalStatusSchema.optional() }).optional();
export const QueryGoalByIdSchema = z.object({ id: z.uuid() }).strict();

export const CreateGoalSchema = z
  .object({
    title: z.string().min(1),
    objective: z.string().min(1),
    successCriteria: z.string().nullable().optional(),
    stopConditions: z.string().nullable().optional(),
    maxIterations: z.number().int().min(MIN_GOAL_ITERATIONS).max(MAX_GOAL_ITERATIONS),
    executorType: GoalExecutorTypeSchema,
    agentId: z.uuid().nullable().optional(),
    agencyId: z.uuid().nullable().optional(),
    context: GoalContextSchema.nullable().optional(),
    autoStart: z.boolean().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.executorType === 'agent' && !data.agentId) {
      ctx.addIssue({ code: 'custom', path: ['agentId'], message: 'agentId is required for agent goals' });
    }
    if (data.executorType === 'agency' && !data.agencyId) {
      ctx.addIssue({ code: 'custom', path: ['agencyId'], message: 'agencyId is required for agency goals' });
    }
  });

export const UpdateGoalSchema = z
  .object({
    id: z.uuid(),
    title: z.string().min(1).optional(),
    objective: z.string().min(1).optional(),
    successCriteria: z.string().nullable().optional(),
    stopConditions: z.string().nullable().optional(),
    maxIterations: z.number().int().min(MIN_GOAL_ITERATIONS).max(MAX_GOAL_ITERATIONS).optional(),
    context: GoalContextSchema.nullable().optional(),
  })
  .strict();

export const ChangeGoalStatusSchema = z
  .object({
    id: z.uuid(),
    status: z.enum(['active', 'paused', 'cancelled', 'completed']),
  })
  .strict();

export type GoalResponse = z.infer<typeof GoalResponseSchema>;
export type CreateGoalInput = z.infer<typeof CreateGoalSchema>;
export type UpdateGoalInput = z.infer<typeof UpdateGoalSchema>;
export type ChangeGoalStatusInput = z.infer<typeof ChangeGoalStatusSchema>;

export function toGoalResponse(entity: GoalEntity): GoalResponse {
  return {
    id: entity.id,
    title: entity.title,
    objective: entity.objective,
    successCriteria: entity.successCriteria ?? null,
    stopConditions: entity.stopConditions ?? null,
    maxIterations: entity.maxIterations,
    iterationCount: entity.iterationCount,
    status: entity.status,
    executorType: entity.executorType,
    agentId: entity.agentId ?? null,
    agencyId: entity.agencyId ?? null,
    currentTaskId: entity.currentTaskId ?? null,
    lastTaskId: entity.lastTaskId ?? null,
    summary: entity.summary ?? null,
    lastDecisionReason: entity.lastDecisionReason ?? null,
    iterations: entity.iterations ?? [],
    context: entity.context ?? null,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

export function toGoalListResponse(entities: GoalEntity[]): GoalResponse[] {
  return entities.map((entity) => toGoalResponse(entity));
}
