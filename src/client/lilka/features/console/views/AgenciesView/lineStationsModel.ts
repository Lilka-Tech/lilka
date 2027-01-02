import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { StepResponse } from '@/server/lilka/steps/inbound/dtos/steps.dto';

export interface StationLoopEdge {
  fromId: string;
  fromIndex: number;
  fromName: string;
  toId: string;
  toIndex: number;
  toName: string;
  kind: 'gate_return' | 'loop_return';
}

export interface ReorderStationsPlan {
  nextEntryStepId?: string;
  stepUpdates: Array<{ id: string; allowedNextStepIds: string[] }>;
}

/**
 * Extracts a safe displayable model name from an agent DTO.
 * `agent.model` is a structured object (`{ id, name, ... }`), never coerce it directly to string.
 */
export function resolveAgentModelName(agent?: Pick<AgentResponse, 'model'> | null): string | null {
  const raw = agent?.model as unknown;
  if (!raw) return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof raw === 'object' && 'name' in raw && typeof (raw as { name?: unknown }).name === 'string') {
    const trimmed = (raw as { name: string }).name.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

export function isTerminalStation(step: Pick<StepResponse, 'stepKind'>): boolean {
  return step.stepKind === 'final' || step.stepKind === 'fail';
}

/**
 * Orders top-level stations along the production line starting from `entryStepId`,
 * followed by reachable forward work stations, then any disconnected work stations,
 * and finally terminal stations (`final` before `fail`).
 */
export function orderLineStations(topLevelSteps: readonly StepResponse[], entryStepId: string | null): StepResponse[] {
  const workSteps = topLevelSteps.filter((step) => !isTerminalStation(step));
  const finalSteps = topLevelSteps.filter((step) => step.stepKind === 'final');
  const failSteps = topLevelSteps.filter((step) => step.stepKind === 'fail');

  const byId = new Map(workSteps.map((step) => [step.id, step]));
  const orderedWork: StepResponse[] = [];
  const visited = new Set<string>();

  const enqueueFrom = (startId: string) => {
    const queue = [startId];
    while (queue.length > 0) {
      const currentId = queue.shift();
      if (!currentId || visited.has(currentId)) continue;
      const step = byId.get(currentId);
      if (!step) continue;
      visited.add(currentId);
      orderedWork.push(step);
      for (const nextId of step.allowedNextStepIds ?? []) {
        if (byId.has(nextId) && !visited.has(nextId)) {
          queue.push(nextId);
        }
      }
    }
  };

  if (entryStepId && byId.has(entryStepId)) {
    enqueueFrom(entryStepId);
  }

  const remaining = workSteps.filter((step) => !visited.has(step.id)).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  for (const step of remaining) {
    enqueueFrom(step.id);
  }

  return [...orderedWork, ...finalSteps, ...failSteps];
}

/**
 * Extracts return / loop-back edges among ordered work stations for the rail summary.
 */
export function computeStationLoopEdges(orderedWorkSteps: readonly StepResponse[]): StationLoopEdge[] {
  const indexById = new Map(orderedWorkSteps.map((step, idx) => [step.id, idx]));
  const byId = new Map(orderedWorkSteps.map((step) => [step.id, step]));
  const edges: StationLoopEdge[] = [];
  const seen = new Set<string>();

  for (let fromIndex = 0; fromIndex < orderedWorkSteps.length; fromIndex += 1) {
    const step = orderedWorkSteps[fromIndex];
    if (step.stepKind === 'quality_gate' && step.returnStepId && indexById.has(step.returnStepId)) {
      const toIndex = indexById.get(step.returnStepId) ?? 0;
      const target = byId.get(step.returnStepId);
      const key = `${step.id}->${step.returnStepId}`;
      if (target && !seen.has(key)) {
        seen.add(key);
        edges.push({
          fromId: step.id,
          fromIndex,
          fromName: step.name,
          toId: target.id,
          toIndex,
          toName: target.name,
          kind: 'gate_return',
        });
      }
    }

    for (const targetId of step.allowedNextStepIds ?? []) {
      const toIndex = indexById.get(targetId);
      if (toIndex === undefined || toIndex > fromIndex) continue;
      const target = byId.get(targetId);
      const key = `${step.id}->${targetId}`;
      if (!target || seen.has(key)) continue;
      seen.add(key);
      edges.push({
        fromId: step.id,
        fromIndex,
        fromName: step.name,
        toId: target.id,
        toIndex,
        toName: target.name,
        kind: step.stepKind === 'quality_gate' ? 'gate_return' : 'loop_return',
      });
    }
  }

  return edges;
}

/**
 * Computes graph route & entry updates to swap a work station with its neighbor (`up` or `down`).
 * Keeps Lilka's graph-owned ordering model (`entryStepId` + `allowedNextStepIds`) without legacy `order` columns.
 */
export function buildReorderStationsPlan(
  orderedWorkSteps: readonly StepResponse[],
  stationId: string,
  direction: 'up' | 'down',
  currentEntryStepId: string | null,
): ReorderStationsPlan | null {
  const idx = orderedWorkSteps.findIndex((step) => step.id === stationId);
  if (idx < 0) return null;
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= orderedWorkSteps.length) return null;

  const firstIdx = Math.min(idx, swapIdx);
  const secondIdx = firstIdx + 1;
  const first = orderedWorkSteps[firstIdx];
  const second = orderedWorkSteps[secondIdx];
  const prev = firstIdx > 0 ? orderedWorkSteps[firstIdx - 1] : null;
  const after = secondIdx + 1 < orderedWorkSteps.length ? orderedWorkSteps[secondIdx + 1] : null;

  const updates = new Map<string, string[]>();
  const replaceTarget = (routes: readonly string[] | undefined, oldId: string, newId: string | null): string[] => {
    const next: string[] = [];
    for (const id of routes ?? []) {
      const mapped = id === oldId ? newId : id;
      if (mapped && !next.includes(mapped)) next.push(mapped);
    }
    if (newId && !next.includes(newId)) next.unshift(newId);
    return next;
  };

  if (prev) {
    const prevRoutes = prev.allowedNextStepIds ?? [];
    if (prevRoutes.includes(first.id) || prevRoutes.length === 0) {
      updates.set(prev.id, replaceTarget(prevRoutes, first.id, second.id));
    }
  }

  // After swap: `second` comes before `first`, so `second` points forward to `first`,
  // and `first` takes `second`'s forward exit (`after`, if any).
  const firstRoutes = (first.allowedNextStepIds ?? []).filter((id) => id !== second.id && id !== first.id);
  const secondRoutes = (second.allowedNextStepIds ?? []).filter((id) => id !== first.id && id !== second.id);

  const nextSecondRoutes = [first.id, ...secondRoutes.filter((id) => id !== after?.id)];
  const nextFirstRoutes = [...(after && (second.allowedNextStepIds ?? []).includes(after.id) ? [after.id] : []), ...firstRoutes];

  updates.set(second.id, [...new Set(nextSecondRoutes)]);
  updates.set(first.id, [...new Set(nextFirstRoutes)]);

  const nextEntryStepId = firstIdx === 0 || currentEntryStepId === first.id ? second.id : undefined;

  return {
    ...(nextEntryStepId ? { nextEntryStepId } : {}),
    stepUpdates: [...updates.entries()].map(([id, allowedNextStepIds]) => ({ id, allowedNextStepIds })),
  };
}
