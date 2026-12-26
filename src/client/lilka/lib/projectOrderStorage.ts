import { useCallback, useEffect, useMemo, useState } from 'react';

const PROJECT_ORDER_STORAGE_KEY = 'lilka:projects:order';

const orderListeners = new Set<(order: string[]) => void>();

export function readProjectOrder(): string[] {
  try {
    const raw = localStorage.getItem(PROJECT_ORDER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      out.push(trimmed);
    }
    return out;
  } catch {
    return [];
  }
}

export function writeProjectOrder(projectIds: string[]): string[] {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const id of projectIds) {
    const trimmed = id.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    clean.push(trimmed);
  }
  try {
    localStorage.setItem(PROJECT_ORDER_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    /* ignore storage errors */
  }
  for (const listener of [...orderListeners]) {
    try {
      listener(clean);
    } catch {
      /* isolate subscriber errors */
    }
  }
  return clean;
}

export function subscribeProjectOrder(listener: (order: string[]) => void): () => void {
  orderListeners.add(listener);
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {
      orderListeners.delete(listener);
    };
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === PROJECT_ORDER_STORAGE_KEY) {
      listener(readProjectOrder());
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    orderListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export type OrderableProject = {
  id: string;
  updatedAt: string | Date;
};

export function sortProjectsByOrder<T extends OrderableProject>(projects: readonly T[], storedOrder: readonly string[]): T[] {
  const byUpdatedDesc = [...projects].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  if (storedOrder.length === 0) return byUpdatedDesc;
  const indexById = new Map<string, number>();
  for (let idx = 0; idx < storedOrder.length; idx += 1) {
    const id = storedOrder[idx];
    if (id !== undefined) indexById.set(id, idx);
  }
  return byUpdatedDesc.sort((a, b) => {
    const aIdx = indexById.get(a.id);
    const bIdx = indexById.get(b.id);
    if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
    if (aIdx !== undefined) return -1;
    if (bIdx !== undefined) return 1;
    return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  });
}

export function reorderProjectIds(currentOrderedIds: readonly string[], sourceId: string, targetId: string, position: 'before' | 'after' = 'before'): string[] {
  if (!sourceId || !targetId || sourceId === targetId) return [...currentOrderedIds];
  const next = currentOrderedIds.filter((id) => id !== sourceId);
  const targetIndex = next.indexOf(targetId);
  if (targetIndex === -1) return [...currentOrderedIds];
  const insertIndex = position === 'after' ? targetIndex + 1 : targetIndex;
  next.splice(insertIndex, 0, sourceId);
  return next;
}

export function moveProjectIdByOffset(currentOrderedIds: readonly string[], projectId: string, delta: -1 | 1): string[] {
  const index = currentOrderedIds.indexOf(projectId);
  if (index === -1) return [...currentOrderedIds];
  const nextIndex = index + delta;
  if (nextIndex < 0 || nextIndex >= currentOrderedIds.length) return [...currentOrderedIds];
  const next = [...currentOrderedIds];
  const [moved] = next.splice(index, 1);
  if (!moved) return [...currentOrderedIds];
  next.splice(nextIndex, 0, moved);
  return next;
}

export function useOrderedProjects<T extends OrderableProject>(projects: readonly T[]) {
  const [storedOrder, setStoredOrder] = useState<string[]>(() => readProjectOrder());

  useEffect(() => {
    setStoredOrder(readProjectOrder());
    return subscribeProjectOrder(setStoredOrder);
  }, []);

  const orderedProjects = useMemo(() => sortProjectsByOrder(projects, storedOrder), [projects, storedOrder]);

  const reorderProjects = useCallback(
    (sourceId: string, targetId: string, position: 'before' | 'after' = 'before') => {
      const currentIds = orderedProjects.map((project) => project.id);
      const next = reorderProjectIds(currentIds, sourceId, targetId, position);
      writeProjectOrder(next);
    },
    [orderedProjects],
  );

  const moveProjectByOffset = useCallback(
    (projectId: string, delta: -1 | 1) => {
      const currentIds = orderedProjects.map((project) => project.id);
      const next = moveProjectIdByOffset(currentIds, projectId, delta);
      writeProjectOrder(next);
    },
    [orderedProjects],
  );

  return { orderedProjects, reorderProjects, moveProjectByOffset };
}
