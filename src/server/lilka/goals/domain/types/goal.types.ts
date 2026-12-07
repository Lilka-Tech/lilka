import { z } from 'zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

const GOAL_STATUSES = ['active', 'paused', 'blocked', 'completed', 'stopped'] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

const GOAL_TURN_TRIGGERS = ['start', 'goal', 'user'] as const;
export type GoalTurnTrigger = (typeof GOAL_TURN_TRIGGERS)[number];

const GOAL_TURN_OUTCOMES = ['continue', 'completed', 'blocked', 'paused', 'stopped', 'no-progress', 'error'] as const;
export type GoalTurnOutcome = (typeof GOAL_TURN_OUTCOMES)[number];

export const GOAL_MAX_OBJECTIVE_CHARS = 4_000;

export const GoalStatusSchema = z.enum(GOAL_STATUSES);
export const GoalTurnTriggerSchema = z.enum(GOAL_TURN_TRIGGERS);
export const GoalTurnOutcomeSchema = z.enum(GOAL_TURN_OUTCOMES);

const GoalTurnRecordSchema = z
  .object({
    runId: z.string().min(1),
    at: z.string().min(1),
    status: z.string().min(1),
    trigger: GoalTurnTriggerSchema,
    toolActivity: z.boolean(),
    outcome: GoalTurnOutcomeSchema,
  })
  .passthrough();

export type GoalTurnRecord = z.infer<typeof GoalTurnRecordSchema>;

export const GoalFrontmatterSchema = z
  .object({
    'lilka-resource': z.literal('goal'),
    'lilka-schema': z.literal(1),
    id: UuidSchema,
    conversationId: UuidSchema,
    objective: z.string().min(1).max(GOAL_MAX_OBJECTIVE_CHARS),
    status: GoalStatusSchema.default('active'),
    completed: z.boolean().default(false),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
    completedAt: z.string().min(1).nullable().optional(),
    turns: z.number().int().nonnegative().default(0),
    lastRunId: z.string().min(1).nullable().optional(),
    lastRunTrigger: GoalTurnTriggerSchema.nullable().optional(),
    pauseReason: z.string().max(2_000).nullable().optional(),
    lastTurn: GoalTurnRecordSchema.nullable().optional(),
  })
  .passthrough();

export interface GoalDocument {
  id: string;
  conversationId: string;
  objective: string;
  status: GoalStatus;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  turns: number;
  lastRunId: string | null;
  lastRunTrigger: GoalTurnTrigger | null;
  pauseReason: string | null;
  lastTurn: GoalTurnRecord | null;
  body: string;
}

export type GoalProjectLocation = {
  localFolderPath?: string | null;
  harnessRepositoryPath?: string | null;
};

export const GOAL_FILE_NAME = 'goal.md' as const;
export const GOAL_PROGRESS_HEADING = '# Progress' as const;

export function normalizeGoalStatus(input: { status: GoalStatus; completed: boolean }): { status: GoalStatus; completed: boolean } {
  if (input.completed && input.status !== 'stopped') return { status: 'completed', completed: true };
  if (input.status === 'completed') return { status: 'completed', completed: true };
  return { status: input.status, completed: false };
}

export function isGoalControlWord(value: string): boolean {
  return /^(?:status|estado|pause|pausar|pausa|resume|retomar|continuar|stop|parar|complete|concluir|concluido|concluído|clear|limpar)$/i.test(value.trim());
}
