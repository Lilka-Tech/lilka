import { isActionableRole, normalizeRole } from '../perception/role-normalization';
import type { AxBounds } from '../types';

/**
 * A flat AX element from a native snapshot, after role normalization. Unlike the
 * perception `AxNode` (a nested tree used for the model), these are flat and
 * carry the opaque `elementId` needed to actuate the element via the native AX
 * API without a coordinate.
 */
export type AxSnapshotElement = {
  elementId: number;
  role: string;
  name?: string;
  value?: string;
  bounds?: AxBounds;
  actionable: boolean;
};

export type AxSnapshot = {
  snapshotId: number;
  elements: AxSnapshotElement[];
};

type RawElement = {
  elementId: number;
  role?: string | null;
  name?: string;
  value?: string;
  bounds?: { x: number; y: number; width: number; height: number };
};

/**
 * Parse the JSON produced by the native `getAxElements` into normalized
 * elements. Raw AX roles ("AXButton") are normalized to the harness vocabulary
 * ("button") and `actionable` is derived — the same normalization the
 * perception providers use, so AX-actuation targets and screenshot/coordinate
 * targets are classified identically. Returns null on malformed input.
 */
export function parseAxSnapshot(json: string): AxSnapshot | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as { snapshotId?: unknown; elements?: unknown };
  if (typeof obj.snapshotId !== 'number' || !Array.isArray(obj.elements)) return null;

  const elements: AxSnapshotElement[] = [];
  for (const raw of obj.elements as RawElement[]) {
    if (!raw || typeof raw.elementId !== 'number') continue;
    const role = normalizeRole(raw.role ?? undefined);
    const element: AxSnapshotElement = { elementId: raw.elementId, role, actionable: isActionableRole(role) };
    if (raw.name) element.name = raw.name;
    if (raw.value) element.value = raw.value;
    if (raw.bounds && [raw.bounds.x, raw.bounds.y, raw.bounds.width, raw.bounds.height].every((n) => typeof n === 'number')) {
      element.bounds = raw.bounds;
    }
    elements.push(element);
  }
  return { snapshotId: obj.snapshotId, elements };
}

/**
 * Find the best actionable element in a snapshot matching a free-text query, so
 * a `findElement` target can be actuated via AX (`AXPress`) instead of clicking
 * a coordinate. Scoring mirrors `resolveElementToPoint`: exact match beats
 * substring, actionable beats non-actionable. Returns the element or null.
 */
export function resolveAxElement(snapshot: AxSnapshot, query: string): AxSnapshotElement | null {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return null;

  let best: { score: number; element: AxSnapshotElement } | null = null;
  for (const element of snapshot.elements) {
    const haystack = [element.name, element.value, element.role].filter((v): v is string => typeof v === 'string' && v.length > 0).map((v) => v.toLowerCase());
    if (haystack.length === 0) continue;
    const exact = haystack.some((h) => h === normalizedQuery);
    const contains = haystack.some((h) => h.includes(normalizedQuery));
    if (!exact && !contains) continue;
    const score = (exact ? 100 : 50) + (element.actionable ? 10 : 0);
    if (!best || score > best.score) best = { score, element };
  }
  return best?.element ?? null;
}
