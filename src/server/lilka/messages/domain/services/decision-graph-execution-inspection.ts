import { z } from 'zod';

// The SAFE per-answer projection for the inspection path. Only the answer discriminator
// plus calibrated, non-sensitive fields survive — never a prompt, tool input/output, raw
// provider payload, or probability distribution. `questionId` (a decision's per-question
// identifier) and `memberId` (a group member's identifier) are safe routing ids, kept so
// the inspection surface can attribute an answer to its question/member.
const answer = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('choice'),
    selectedId: z.string(),
    confidence: z.number().optional(),
    questionId: z.string().optional(),
    memberId: z.string().optional(),
  }),
  z.object({ kind: z.literal('noul'), probabilityTrue: z.number(), questionId: z.string().optional(), memberId: z.string().optional() }),
  z.object({
    kind: z.literal('score'),
    expected: z.number(),
    confidence: z.number().optional(),
    questionId: z.string().optional(),
    memberId: z.string().optional(),
  }),
  z.object({ kind: z.literal('abstain'), questionId: z.string().optional(), memberId: z.string().optional() }),
  // A per-question decode/answer error is a safe discriminator (no payload) — kept so a
  // single errored question in a group/decision never fails the whole path projection.
  z.object({ kind: z.literal('error'), questionId: z.string().optional(), memberId: z.string().optional() }),
]);

// `path[].kind` is a free-form node/step kind: `choice`/`noul`/`score`/`group`/`tool`/
// `terminal`/`route` and now `decision`. A decision contributes per-question `answer`
// entries, a `routeId` entry for the winning assembly route, and `effect` entries of the
// form `plan:<id>:success|:error` for each executed tool plan — all already expressible by
// the fields below, so the schema needs no new shape for decisions.
export const GraphExecutionSchema = z.object({
  version: z.literal(1),
  revision: z.number().int().nonnegative(),
  engine: z.string(),
  path: z
    .array(z.object({ nodeId: z.string(), kind: z.string(), answer: answer.optional(), routeId: z.string().optional(), effect: z.string().optional() }))
    .max(256),
});
export type GraphExecution = z.infer<typeof GraphExecutionSchema>;

/** Select only safe decision fields from persisted provider metadata. Never return prompts or Tool input/output. */
export function graphExecutionFromMetadata(metadata: unknown): GraphExecution | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const record = metadata as Record<string, unknown>;
  const result = GraphExecutionSchema.safeParse({
    version: record.graphVersion,
    revision: record.graphRevision,
    engine: record.graphEngine,
    path: record.graphPath,
  });
  return result.success ? result.data : null;
}
