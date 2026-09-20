import type { ExecutableAgencyStep } from '@/server/lilka/tasks/domain/use-cases/types';
import type { CloudRuntimeSnapshot } from '@/server/shared/cloud/cloud-runtime-snapshot.types';
import { AGENCY_FAIL_STEP_NAME, AGENCY_FINAL_STEP_NAME } from '@/server/shared/constants/agency-final-step.constants';

export function snapshotToExecutableSteps(snapshot: CloudRuntimeSnapshot, agencyId?: string | null): ExecutableAgencyStep[] {
  return snapshot.steps.map((step) => ({
    id: step.id,
    name: inferStepName(step),
    description: step.prompt,
    agencyId: agencyId ?? undefined,
    stepKind: step.stepKind ?? 'normal',
    allowedNextStepIds: step.allowedNextStepIds ?? [],
    maxRetries: Math.max(0, (step.maxAttempts ?? 1) - 1),
    numberOfReexecutions: step.numberOfReexecutions ?? 1,
    agent: { id: step.id, name: inferStepName(step) },
    parallelChildren: [],
  }));
}

export function snapshotEntryStepId(snapshot: CloudRuntimeSnapshot): string {
  const entryStepId = snapshot.kind === 'agent' ? snapshot.steps[0]?.id : snapshot.entryStepId;
  if (!entryStepId) throw new Error('Harness agency requires a valid entryStepId');
  return entryStepId;
}

function inferStepName(step: CloudRuntimeSnapshot['steps'][number]): string {
  if (step.stepKind === 'final') return AGENCY_FINAL_STEP_NAME;
  if (step.stepKind === 'fail') return AGENCY_FAIL_STEP_NAME;
  if (step.stepKind === 'quality_gate') return `Review:${step.id}`;
  return step.id;
}
