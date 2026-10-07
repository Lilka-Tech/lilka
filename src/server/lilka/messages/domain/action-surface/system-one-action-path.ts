import type { ActionSurfaceTraceEvent } from '@/server/shared/types/action-surface';
import type { SystemOneObservation } from '../types/system-one-resume.types';

/** Compact path summary for choice models (recent effects + surface decisions). */
export function buildActionPath(input: { observations: SystemOneObservation[]; trace: ActionSurfaceTraceEvent[] }): Array<Record<string, unknown>> {
  const steps: Array<Record<string, unknown>> = [];
  for (const observation of input.observations.slice(-10)) {
    steps.push({
      kind: 'effect',
      tool: observation.toolName,
      ok: observation.ok,
      ...(observation.actionId ? { actionId: observation.actionId } : {}),
      ...(observation.actionLabel ? { label: observation.actionLabel } : {}),
      ...(observation.providerId ? { providerId: observation.providerId } : {}),
      ...(observation.error ? { error: observation.error } : {}),
    });
  }
  for (const event of input.trace.filter((entry) => entry.phase === 'choice' || entry.phase === 'execution').slice(-8)) {
    steps.push({
      kind: 'surface',
      phase: event.phase,
      ...(event.actionId ? { actionId: event.actionId } : {}),
      ...(event.providerId ? { providerId: event.providerId } : {}),
    });
  }
  return steps.slice(-14);
}
