import { z } from 'zod';
import { type CurationAuthority, CurationAuthoritySchema } from './history.types';

/** Separate from model output and provider state. Legacy batches have no grant. */
export const ReassessmentResumeConsentSchema = z
  .object({
    version: z.literal(1),
    principalId: z.string().uuid(),
    batchId: z.string().uuid(),
    batchKey: z.string().min(1).max(256),
    policyVersion: z.number().int().positive(),
    capturePolicyVersion: z.number().int().positive(),
    authorizedAt: z.string().datetime(),
  })
  .strict();
export type ReassessmentResumeConsent = z.infer<typeof ReassessmentResumeConsentSchema>;

/** Admission only; source, project, device and provider authorization is still
 * repeated by the normal reassessment execution before any evidence/model I/O. */
export function hasReassessmentResumeConsent(
  batch: {
    id: string;
    batchKey: string;
    state: string;
    authority: CurationAuthority;
    reassessmentResumeConsent?: unknown;
  },
  principalId: string,
): boolean {
  const consent = ReassessmentResumeConsentSchema.safeParse(batch.reassessmentResumeConsent);
  const authority = CurationAuthoritySchema.safeParse(batch.authority);
  if (!consent.success || !authority.success || !authority.data.reassessment || batch.state !== 'pending') return false;
  const value = consent.data;
  return (
    value.principalId === principalId &&
    authority.data.principalId === principalId &&
    value.batchId === batch.id &&
    authority.data.batchId === batch.id &&
    value.batchKey === batch.batchKey &&
    value.policyVersion === authority.data.policyVersion &&
    value.capturePolicyVersion === authority.data.capturePolicyVersion
  );
}
