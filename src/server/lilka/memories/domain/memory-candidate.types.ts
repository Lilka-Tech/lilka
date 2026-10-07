import { z } from 'zod';
import { nativeMemoryPathProblem } from '@/server/shared/helpers/native-memory-path.helper';

/** Exported pattern guides structured-output providers; native validation remains authoritative. */
export const MemoryCandidatePathSchema = z
  .string()
  .max(1024)
  // biome-ignore lint/suspicious/noControlCharactersInRegex: excludes control bytes from exported paths by design.
  .regex(/^(?:memory\.md|(?![A-Za-z]:)(?:[^./\\\x00-\x1F\x7F][^/\\\x00-\x1F\x7F]*\/)+[^./\\\x00-\x1F\x7F][^/\\\x00-\x1F\x7F]*\.md)$(?![\s\S])/)
  .refine((path) => nativeMemoryPathProblem(path) === null, 'Invalid native memory document path')
  .describe(
    'Relative Markdown document path: use category/name.md (for example decisions/storage.md) for detailed secondary memory. Only the concise principal may use memory.md. Include the .md extension. No absolute paths, traversal, hidden segments, backslashes or control characters.',
  );

export const MemoryClaimSchema = z
  .object({
    text: z.string().min(1).max(10000),
    sourceIds: z.array(z.uuid()).min(1).max(100),
    basis: z.enum(['observation', 'user-declaration', 'decision', 'hypothesis']),
  })
  .strict();
export const MemoryCandidateInputSchema = z
  .object({
    kind: z.enum(['preference', 'context', 'decision', 'procedure', 'correction']),
    title: z.string().min(1).max(300),
    claims: z.array(MemoryClaimSchema).min(1).max(100),
    knowledgeScope: z.enum(['personal', 'project']),
    evidenceStatus: z.enum(['supported', 'conflicting', 'insufficient']).default('supported'),
    reason: z.string().min(1).max(4000),
    domainId: z.uuid().optional(),
    skillIds: z.array(z.uuid()).max(20).default([]),
    operation: z.discriminatedUnion('type', [
      z.object({ type: z.literal('create'), path: MemoryCandidatePathSchema, body: z.string().min(1).max(100000) }).strict(),
      z
        .object({ type: z.enum(['update', 'replace']), recordId: z.uuid(), expectedRevision: z.number().int().positive(), body: z.string().min(1).max(100000) })
        .strict(),
      z
        .object({
          type: z.literal('relate'),
          recordId: z.uuid(),
          expectedRevision: z.number().int().positive(),
          relatedRecordIds: z.array(z.uuid()).min(1).max(50),
        })
        .strict(),
      z.object({ type: z.literal('discard') }).strict(),
      z
        .object({
          type: z.literal('propose-improvement'),
          skillId: z.uuid(),
          content: z.string().min(1).max(100000),
          validationPlan: z.string().min(1).max(8000),
        })
        .strict(),
    ]),
  })
  .strict();
export type MemoryCandidateInput = z.infer<typeof MemoryCandidateInputSchema>;
export type MemoryCandidateState = 'pending' | 'consolidated' | 'discarded' | 'awaiting-resolution';
export interface MemoryCandidate {
  id: string;
  taskId: string;
  scope: string;
  runId: string;
  batchId: string;
  principalId: string;
  sourceReferences: Array<{ sourceId: string; batchId: string; episodeKey: string }>;
  sourceIds: string[];
  state: MemoryCandidateState;
  revision: number;
  dedupeKey: string;
  input: MemoryCandidateInput | null;
  result: { recordId?: string; revision?: number; proposalId?: string; reason?: string; nextRetryAt?: string } | null;
  createdAt: string;
  updatedAt: string;
}
