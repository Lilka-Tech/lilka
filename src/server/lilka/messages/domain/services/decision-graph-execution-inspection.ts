import { z } from 'zod';

const answer = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('choice'), selectedId: z.string(), confidence: z.number().optional() }),
  z.object({ kind: z.literal('noul'), probabilityTrue: z.number() }),
  z.object({ kind: z.literal('score'), expected: z.number(), confidence: z.number().optional() }),
  z.object({ kind: z.literal('abstain') }),
]);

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
