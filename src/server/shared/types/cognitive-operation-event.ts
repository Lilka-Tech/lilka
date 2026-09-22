import { z } from 'zod';
import { UuidSchema } from '../zod/uuid.schema';

const COGNITIVE_OPERATIONS = [
  'loop',
  'reasoning',
  'generation',
  'coding',
  'tool_selection',
  'tool_arguments',
  'memory_selection',
  'memory_write',
  'knowledge_selection',
  'context_selection',
  'subagent_selection',
  'workflow_transition',
] as const;
const EngineRefSchema = z.object({ kind: z.enum(['model', 'acp']), id: UuidSchema });

/** Audit fields only; provider configuration, prompts, memory contents and errors are never copied. */
export const CognitiveOperationPayloadSchema = z.object({
  operation: z.enum(COGNITIVE_OPERATIONS),
  engine: EngineRefSchema.optional(),
  engineName: z.string().max(500).optional(),
  destination: EngineRefSchema.optional(),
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
