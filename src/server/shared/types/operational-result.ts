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

export type OperationalResultV1 = {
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
const OperationalResultV1Schema = z.object({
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

const ProbabilitySchema = z.number().min(0).max(1);
const CapabilityRefSchema = z.object({
  kind: z.enum(['tool', 'mcp', 'filesystem', 'knowledge', 'memory', 'agent', 'workflow']),
  id: z.string().min(1),
  transport: z.string().optional(),
});
const ArgumentRecordSchema = z.record(
  z.string(),
  z.object({
    value: z.unknown(),
    source: z.enum([
      'constant',
      'schema_default',
      'authenticated_identity',
      'active_project',
      'workspace_context',
      'message_slot',
      'finite_choice',
      'prior_result',
      'user_input',
      'generative',
    ]),
    sourceId: z.string(),
    evidence: z.array(z.string()).optional(),
    version: z.string().optional(),
  }),
);
const DecisionAnswerV2Schema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('choice'),
    selectedId: z.string(),
    probabilities: z.record(z.string(), ProbabilitySchema),
    confidence: ProbabilitySchema.optional(),
  }),
  z.object({
    kind: z.literal('score'),
    expected: z.number(),
    legend: z.array(z.object({ id: z.string(), label: z.string(), value: z.number() })).min(1),
    probabilities: z.record(z.string(), ProbabilitySchema),
    confidence: ProbabilitySchema.optional(),
  }),
  z.object({ kind: z.literal('noul'), probabilityTrue: ProbabilitySchema, confidence: ProbabilitySchema.optional() }),
]);

const CollectionPresentationSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('table'),
    columns: z
      .array(z.object({ key: z.string(), label: z.string() }))
      .min(1)
      .max(20),
  }),
  z.object({ kind: z.enum(['list', 'cards']), fields: z.array(z.string()).min(1).max(20) }),
]);

const OutcomeSchemas: Record<string, z.ZodType<unknown>> = {
  decision: z.object({
    kind: z.literal('decision'),
    id: z.string(),
    questionId: z.string(),
    questionKind: z.enum(['choice', 'score', 'noul']),
    answer: DecisionAnswerV2Schema,
    disposition: z.enum(['qualified', 'abstain', 'fallback', 'ask_user']),
    threshold: ProbabilitySchema,
    evidence: OperationalEvidenceSchema,
  }),
  action_proposal: z.object({
    kind: z.literal('action_proposal'),
    id: z.string(),
    decisionIds: z.array(z.string()),
    capability: CapabilityRefSchema,
    operation: z.string(),
    arguments: ArgumentRecordSchema,
    effect: z.enum(['read', 'write', 'delegate', 'transition']),
    requiresConfirmation: z.boolean(),
  }),
  tool_call: z.object({
    kind: z.literal('tool_call'),
    id: z.string(),
    proposalId: z.string(),
    capabilityId: z.string(),
    arguments: z.record(z.string(), z.unknown()),
    effectFingerprint: z.string(),
  }),
  observation: z.object({
    kind: z.literal('observation'),
    id: z.string(),
    proposalId: z.string(),
    capability: CapabilityRefSchema,
    arguments: ArgumentRecordSchema,
    result: z.unknown().optional(),
    error: z.object({ code: z.string(), message: z.string(), recoverable: z.boolean() }).optional(),
    evidence: OperationalEvidenceSchema,
  }),
  input_request: z.object({
    kind: z.literal('input_request'),
    id: z.string(),
    requestId: z.string(),
    checkpointVersion: z.number().int().nonnegative(),
    schema: z.record(z.string(), z.unknown()),
    fields: z.array(z.string()).min(1),
  }),
  collection: z
    .object({
      kind: z.literal('collection'),
      id: z.string(),
      sourceObservationId: z.string(),
      presentation: z.union([CollectionPresentationSchema, z.object({ kind: z.literal('raw') })]),
      rows: z.array(z.record(z.string(), z.unknown())).max(200).optional(),
      raw: z.unknown().optional(),
    })
    .superRefine((value, context) => {
      if (value.presentation.kind === 'raw' && value.raw === undefined) {
        context.addIssue({ code: 'custom', path: ['raw'], message: 'Raw collection fallback requires raw data' });
      }
      if (value.presentation.kind !== 'raw' && value.rows === undefined) {
        context.addIssue({ code: 'custom', path: ['rows'], message: 'Declared collection presentation requires rows' });
      }
    }),
  conclusion: z.object({
    kind: z.literal('conclusion'),
    id: z.string(),
    status: z.enum(['completed', 'abstained', 'unsupported', 'invalid', 'partial', 'failed']),
    stopReason: z.string(),
    failedOperation: z.object({ operation: z.string(), capability: CapabilityRefSchema.optional() }).optional(),
    result: z.unknown().optional(),
    partialResult: z.unknown().optional(),
    recoverableAction: z.object({ kind: z.enum(['none', 'retry', 'ask_user', 'configure', 'resume']), detail: z.string().optional() }),
  }),
};

const OperationalOutcomeV2Schema = z.custom<OperationalOutcomeV2>((value) => {
  if (!value || typeof value !== 'object' || !('kind' in value) || typeof value.kind !== 'string') return false;
  return OutcomeSchemas[value.kind]?.safeParse(value).success === true;
});

export type OperationalArgumentV2 = {
  value: unknown;
  source:
    | 'constant'
    | 'schema_default'
    | 'authenticated_identity'
    | 'active_project'
    | 'workspace_context'
    | 'message_slot'
    | 'finite_choice'
    | 'prior_result'
    | 'user_input'
    | 'generative';
  sourceId: string;
  evidence?: string[];
  version?: string;
};

export type OperationalOutcomeV2 =
  | {
      kind: 'decision';
      id: string;
      questionId: string;
      questionKind: 'choice' | 'score' | 'noul';
      answer:
        | { kind: 'choice'; selectedId: string; probabilities: Record<string, number>; confidence?: number }
        | {
            kind: 'score';
            expected: number;
            legend: Array<{ id: string; label: string; value: number }>;
            probabilities: Record<string, number>;
            confidence?: number;
          }
        | { kind: 'noul'; probabilityTrue: number; confidence?: number };
      disposition: 'qualified' | 'abstain' | 'fallback' | 'ask_user';
      threshold: number;
      evidence: OperationalEvidence[];
    }
  | {
      kind: 'action_proposal';
      id: string;
      decisionIds: string[];
      capability: { kind: 'tool' | 'mcp' | 'filesystem' | 'knowledge' | 'memory' | 'agent' | 'workflow'; id: string; transport?: string };
      operation: string;
      arguments: Record<string, OperationalArgumentV2>;
      effect: 'read' | 'write' | 'delegate' | 'transition';
      requiresConfirmation: boolean;
    }
  | { kind: 'tool_call'; id: string; proposalId: string; capabilityId: string; arguments: Record<string, unknown>; effectFingerprint: string }
  | {
      kind: 'observation';
      id: string;
      proposalId: string;
      capability: { kind: 'tool' | 'mcp' | 'filesystem' | 'knowledge' | 'memory' | 'agent' | 'workflow'; id: string; transport?: string };
      arguments: Record<string, OperationalArgumentV2>;
      result?: unknown;
      error?: { code: string; message: string; recoverable: boolean };
      evidence: OperationalEvidence[];
    }
  | { kind: 'input_request'; id: string; requestId: string; checkpointVersion: number; schema: Record<string, unknown>; fields: string[] }
  | {
      kind: 'collection';
      id: string;
      sourceObservationId: string;
      presentation: { kind: 'table'; columns: Array<{ key: string; label: string }> } | { kind: 'list' | 'cards'; fields: string[] } | { kind: 'raw' };
      rows?: Array<Record<string, unknown>>;
      raw?: unknown;
    }
  | {
      kind: 'conclusion';
      id: string;
      status: 'completed' | 'abstained' | 'unsupported' | 'invalid' | 'partial' | 'failed';
      stopReason: string;
      failedOperation?: {
        operation: string;
        capability?: { kind: 'tool' | 'mcp' | 'filesystem' | 'knowledge' | 'memory' | 'agent' | 'workflow'; id: string; transport?: string };
      };
      result?: unknown;
      partialResult?: unknown;
      recoverableAction: { kind: 'none' | 'retry' | 'ask_user' | 'configure' | 'resume'; detail?: string };
    };

export type OperationalResultV2 = {
  version: 2;
  engine: { kind: 'decision' | 'generative'; provider: string; model?: string; configuredEngineId?: string };
  effectivePolicyHash: string;
  capabilitySetHash: string;
  traceRefs: string[];
  outcomes: OperationalOutcomeV2[];
  durationMs: number;
};

export type OperationalResult = OperationalResultV1 | OperationalResultV2;

const OperationalResultV2Schema = z.object({
  version: z.literal(2),
  engine: z.object({ kind: z.enum(['decision', 'generative']), provider: z.string(), model: z.string().optional(), configuredEngineId: z.string().optional() }),
  effectivePolicyHash: z.string().min(1),
  capabilitySetHash: z.string().min(1),
  traceRefs: z.array(z.string()),
  outcomes: z.array(OperationalOutcomeV2Schema),
  durationMs: z.number().nonnegative(),
}) as z.ZodType<OperationalResultV2>;

/** Validation for both legacy and native closed-runtime results. Parsing never grants authority. */
export const OperationalResultSchema = z.union([OperationalResultV1Schema, OperationalResultV2Schema]) as z.ZodType<OperationalResult>;
