import { z } from 'zod';

/** Provider-neutral meaning consumed by activity, handoffs and process routing. */
export type OperationalEvidence = {
  sourceId: string;
  messageId?: string;
  excerpt?: string;
  start?: number;
  end?: number;
};

/** Keep incompatible measurement semantics distinct. None grants execution authority. */
export type OperationalMeasures = {
  probability?: { value: number; meaning: 'exclusive_candidate_probability'; alternatives?: Record<string, number> };
  confidence?: { value: number; meaning: 'engine_reported_confidence' };
  score?: { value: number; meaning: string; scale?: { minimum: number; maximum: number } };
};

export type OperationalOutcome =
  | { kind: 'observation'; id: string; interpretation: unknown; evidence: OperationalEvidence[] }
  | {
      kind: 'decision';
      id: string;
      evaluation: string;
      selectedCandidateId: string;
      candidates: Array<{ id: string; description: string }>;
      criteria: string;
      measures: OperationalMeasures;
      evidence: OperationalEvidence[];
    }
  | { kind: 'action_proposal'; id: string; decisionIds: string[]; operation: string; arguments: Record<string, unknown>; authorization: 'pending' }
  | { kind: 'tool_call'; id: string; proposalId: string; toolName: string; arguments: Record<string, unknown>; authorizationId: string }
  | {
      kind: 'delegation';
      id: string;
      proposalId: string;
      recipientAgentId: string;
      task: unknown;
      evidence: OperationalEvidence[];
      sharedContext: unknown;
      control: 'return' | 'transfer';
      authorizationId: string;
    }
  | { kind: 'conclusion'; id: string; status: 'completed' | 'abstained' | 'unsupported' | 'invalid'; result?: unknown; reason?: string };

export type OperationalResult = {
  version: 1;
  engine: { kind: 'decision' | 'generative'; provider: string; model?: string; configuredEngineId?: string };
  outcomes: OperationalOutcome[];
  durationMs: number;
};

const OperationalEvidenceSchema = z.array(
  z.object({
    sourceId: z.string(),
    messageId: z.string().optional(),
    excerpt: z.string().optional(),
    start: z.number().optional(),
    end: z.number().optional(),
  }),
);

/** Validation for persisted and streamed structured results; displaying one never authorizes an action. */
export const OperationalResultSchema = z.object({
  version: z.literal(1),
  engine: z.object({ kind: z.enum(['decision', 'generative']), provider: z.string(), model: z.string().optional(), configuredEngineId: z.string().optional() }),
  durationMs: z.number().nonnegative(),
  outcomes: z.array(
    z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('observation'), id: z.string(), interpretation: z.unknown(), evidence: OperationalEvidenceSchema }),
      z.object({
        kind: z.literal('decision'),
        id: z.string(),
        evaluation: z.string(),
        selectedCandidateId: z.string(),
        candidates: z.array(z.object({ id: z.string(), description: z.string() })),
        criteria: z.string(),
        measures: z.object({
          probability: z
            .object({ value: z.number(), meaning: z.literal('exclusive_candidate_probability'), alternatives: z.record(z.string(), z.number()).optional() })
            .optional(),
          confidence: z.object({ value: z.number(), meaning: z.literal('engine_reported_confidence') }).optional(),
          score: z.object({ value: z.number(), meaning: z.string(), scale: z.object({ minimum: z.number(), maximum: z.number() }).optional() }).optional(),
        }),
        evidence: OperationalEvidenceSchema,
      }),
      z.object({
        kind: z.literal('action_proposal'),
        id: z.string(),
        decisionIds: z.array(z.string()),
        operation: z.string(),
        arguments: z.record(z.string(), z.unknown()),
        authorization: z.literal('pending'),
      }),
      z.object({
        kind: z.literal('tool_call'),
        id: z.string(),
        proposalId: z.string(),
        toolName: z.string(),
        arguments: z.record(z.string(), z.unknown()),
        authorizationId: z.string(),
      }),
      z.object({
        kind: z.literal('delegation'),
        id: z.string(),
        proposalId: z.string(),
        recipientAgentId: z.string(),
        task: z.unknown(),
        evidence: OperationalEvidenceSchema,
        sharedContext: z.unknown(),
        control: z.enum(['return', 'transfer']),
        authorizationId: z.string(),
      }),
      z.object({
        kind: z.literal('conclusion'),
        id: z.string(),
        status: z.enum(['completed', 'abstained', 'unsupported', 'invalid']),
        result: z.unknown().optional(),
        reason: z.string().optional(),
      }),
    ]),
  ),
});
