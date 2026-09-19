import { z } from 'zod';
import { COGNITIVE_OPERATIONS, CognitiveEngineRefSchema } from './cognitive-policy';

/** Audit fields only; provider configuration, prompts, memory contents and errors are never copied. */
export const CognitiveOperationPayloadSchema = z.object({
  operation: z.enum(COGNITIVE_OPERATIONS),
  engine: CognitiveEngineRefSchema.optional(),
  engineName: z.string().max(500).optional(),
  destination: CognitiveEngineRefSchema.optional(),
  destinationName: z.string().max(500).optional(),
  escalationOperation: z.enum(COGNITIVE_OPERATIONS).optional(),
  agentId: z.string().uuid().optional(),
  source: z.enum(['legacy', 'explicit']),
  outcome: z.enum(['requested', 'completed', 'fallback', 'escalated', 'skipped', 'rejected', 'retry']),
  reason: z.string().max(200).optional(),
  summary: z.string().max(500).optional(),
});
export type CognitiveOperationPayload = z.infer<typeof CognitiveOperationPayloadSchema>;
export type CognitiveOperationChunk = { type: 'cognitive-operation'; eventId: string; payload: CognitiveOperationPayload };
