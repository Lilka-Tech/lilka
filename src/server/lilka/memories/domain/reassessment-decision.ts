import { z } from 'zod';

const reviewedSourceIds = z.array(z.string().uuid()).min(1).max(1000);
/** No provider, scope, path or record ID is accepted from the model. */
export const ReassessmentDecisionInputSchema = z.discriminatedUnion('outcome', [
  z
    .object({
      outcome: z.literal('replace'),
      content: z.string().trim().min(1).max(100_000),
      sourceIds: z.array(z.string().uuid()).min(1).max(1000),
      reviewedSourceIds,
    })
    .strict(),
  z.object({ outcome: z.literal('remove'), reason: z.string().trim().min(1).max(4000), reviewedSourceIds }).strict(),
]);
export type ReassessmentDecisionInput = z.infer<typeof ReassessmentDecisionInputSchema>;
export type ReassessmentDecision = {
  input: ReassessmentDecisionInput;
  taskId: string;
  deletionId: string;
  writeId: string;
  agencyVersion: string;
  promptVersion: string;
  publishedAt: string;
};

/** Provider application only; provenance and physical erasure are separate. */
export type ReassessmentApplication = {
  operationHash: string;
  state: 'unknown' | 'applied';
  attempts: number;
  updatedAt: string;
  errorCode: string | null;
  finalizedAt?: string;
};
