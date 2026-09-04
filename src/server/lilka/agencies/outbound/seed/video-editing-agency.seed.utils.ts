export type StepLike = {
  id: string;
  name: string;
  parentId?: string | null;
  stepKind?: string;
};

const CORE_ROOT_STEP_NAMES = ['Understand', 'Editorial Parallel', 'Build Video', 'Review'] as const;

export function stepIdentityKey(step: StepLike): string {
  return `${step.parentId ?? 'root'}:${step.name}`;
}

/** Returns duplicate step IDs to remove, keeping the first occurrence per (parent, name). */
export function findDuplicateStepIds(steps: StepLike[]): string[] {
  const seen = new Map<string, string>();
  const duplicateIds: string[] = [];

  for (const step of steps) {
    const key = stepIdentityKey(step);
    const canonicalId = seen.get(key);
    if (!canonicalId) {
      seen.set(key, step.id);
      continue;
    }
    duplicateIds.push(step.id);
  }

  return duplicateIds;
}

export function findRootStepByName(steps: StepLike[], name: string): StepLike | undefined {
  return steps.find((step) => !step.parentId && step.name === name);
}

export function findChildStepByName(steps: StepLike[], parentId: string, name: string): StepLike | undefined {
  return steps.find((step) => step.parentId === parentId && step.name === name);
}

export function hasCoreVideoEditingSteps(steps: StepLike[]): boolean {
  return CORE_ROOT_STEP_NAMES.every((name) => findRootStepByName(steps, name) !== undefined);
}

export function remapAllowedNextStepIds(allowedNextStepIds: string[], duplicateToCanonical: Map<string, string>): string[] {
  const remapped = allowedNextStepIds
    .map((id) => duplicateToCanonical.get(id) ?? id)
    .filter((id, index, array) => array.indexOf(id) === index);
  return remapped;
}

export function buildDuplicateToCanonicalMap(steps: StepLike[]): Map<string, string> {
  const seen = new Map<string, string>();
  const duplicateToCanonical = new Map<string, string>();

  for (const step of steps) {
    const key = stepIdentityKey(step);
    const canonicalId = seen.get(key);
    if (!canonicalId) {
      seen.set(key, step.id);
      continue;
    }
    duplicateToCanonical.set(step.id, canonicalId);
  }

  return duplicateToCanonical;
}
