import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { type GoalDocument, GoalStatusSchema, GoalTurnOutcomeSchema, GoalTurnTriggerSchema } from '../../domain/types/goal.types';

const GoalTurnResponseSchema = z.object({
  runId: z.string().min(1),
  at: z.string().min(1),
  status: z.string().min(1),
  trigger: GoalTurnTriggerSchema,
  toolActivity: z.boolean(),
  outcome: GoalTurnOutcomeSchema,
});

export const GoalResponseSchema = z.object({
  id: z.string().min(1),
  conversationId: z.string().min(1),
  objective: z.string().min(1),
  status: GoalStatusSchema,
  completed: z.boolean(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  completedAt: z.string().nullable(),
  turns: z.number().int().nonnegative(),
  lastRunId: z.string().nullable(),
  lastRunTrigger: GoalTurnTriggerSchema.nullable(),
  pauseReason: z.string().nullable(),
  lastTurn: GoalTurnResponseSchema.nullable(),
});

export type GoalResponse = z.infer<typeof GoalResponseSchema>;

export const QueryGoalSchema = z.object({ conversationId: UuidSchema });
export const UpdateGoalStatusSchema = z.object({
  conversationId: UuidSchema,
  status: GoalStatusSchema,
  evidence: z.string().max(10_000).optional().nullable(),
});
export const ClearGoalSchema = z.object({ conversationId: UuidSchema });
export const ListGoalsSchema = z.object({
  projectId: UuidSchema,
  status: GoalStatusSchema.optional(),
});

export const GoalListResponseSchema = z.array(GoalResponseSchema);
export const ClearGoalResponseSchema = z.object({ cleared: z.boolean() });

export function toGoalResponse(document: GoalDocument): GoalResponse {
  return {
    id: document.id,
    conversationId: document.conversationId,
    objective: document.objective,
    status: document.status,
    completed: document.completed,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    completedAt: document.completedAt,
    turns: document.turns,
    lastRunId: document.lastRunId,
    lastRunTrigger: document.lastRunTrigger,
    pauseReason: document.pauseReason,
    lastTurn: document.lastTurn,
  };
}
