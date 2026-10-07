import type { CurationAuthority } from '../history.types';
/** The memory executor accepts a captured flat graph only. Arbitrary agency
 * branching/subagencies remain governed by their normal runtime. */
export function frozenMemoryAgency(authority: CurationAuthority | undefined) {
  if (!authority?.engineRunId || authority.reassessment) return null;
  const bindings = authority.stageBindings;
  if (
    !bindings?.length ||
    bindings.some((binding) => !binding.stepName || !binding.allowedNextStepIds || !binding.entryStepId || !binding.finalStepId || !binding.failStepId)
  )
    throw new Error('Frozen engine graph unavailable');
  const first = bindings[0]!;
  const steps = bindings.map((binding) => ({
    id: binding.stepId,
    name: binding.stepName!,
    description: binding.description ?? '',
    agent: { id: binding.agentId!, name: binding.stepName! },
    agentId: binding.agentId!,
    agencyId: binding.agencyId,
    stepKind: 'normal' as const,
    allowedNextStepIds: binding.allowedNextStepIds!,
    parentId: null,
  }));
  return {
    entryStepId: first.entryStepId!,
    steps: [
      ...steps,
      ...[
        { id: first.finalStepId!, name: 'Final', stepKind: 'final' as const },
        { id: first.failStepId!, name: 'Fail', stepKind: 'fail' as const },
      ].map((step) => ({ ...step, description: '', agent: null, agentId: null, agencyId: first.agencyId, allowedNextStepIds: [], parentId: null })),
    ],
  };
}
