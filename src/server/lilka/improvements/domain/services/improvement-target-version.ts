import { createHash } from 'node:crypto';
export function improvementTargetVersion(content: string | null): string {
  return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}

/** Only executable instruction fields; relation load order cannot change the digest. */
export function agencyImprovementVersion(agency: {
  id: string;
  name: string;
  description: string;
  entryStepId?: string | null;
  steps?: Array<{
    id: string;
    name: string;
    description?: string | null;
    agentId?: string | null;
    subAgencyId?: string | null;
    parentId?: string | null;
    allowedNextStepIds?: string[] | null;
    stepKind?: string | null;
  }>;
}): string {
  return improvementTargetVersion(
    JSON.stringify({
      id: agency.id,
      name: agency.name,
      description: agency.description,
      entryStepId: agency.entryStepId ?? null,
      steps: (agency.steps ?? [])
        .map((step) => ({
          id: step.id,
          name: step.name,
          description: step.description ?? null,
          agentId: step.agentId ?? null,
          subAgencyId: step.subAgencyId ?? null,
          parentId: step.parentId ?? null,
          stepKind: step.stepKind ?? null,
          allowedNextStepIds: [...(step.allowedNextStepIds ?? [])].sort(),
        }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    }),
  );
}
