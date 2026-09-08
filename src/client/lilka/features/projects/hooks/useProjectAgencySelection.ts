import { useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';

/** The URL owns selection so notifications and browser history cannot retain another agency. */
export function useProjectAgencySelection(projectId: string, agencyIds: readonly string[]) {
  const [searchParams, setSearchParams] = useSearchParams();
  const storageKey = `lilka:project:${projectId}:activeAgency`;
  const requested = searchParams.get('agency');
  let stored: string | null = null;
  try {
    stored = sessionStorage.getItem(storageKey);
  } catch {
    /* Storage may be unavailable. */
  }
  const activeAgencyId = requested
    ? agencyIds.includes(requested)
      ? requested
      : null
    : stored && agencyIds.includes(stored)
      ? stored
      : (agencyIds[0] ?? null);

  useEffect(() => {
    if (!activeAgencyId) return;
    try {
      sessionStorage.setItem(storageKey, activeAgencyId);
    } catch {
      /* Storage may be unavailable. */
    }
    if (requested) return;
    const next = new URLSearchParams(searchParams);
    next.set('agency', activeAgencyId);
    setSearchParams(next, { replace: true });
  }, [activeAgencyId, requested, searchParams, setSearchParams, storageKey]);

  const selectAgency = useCallback(
    (agencyId: string) => {
      if (!agencyIds.includes(agencyId)) return;
      const next = new URLSearchParams(searchParams);
      next.set('agency', agencyId);
      next.delete('task');
      setSearchParams(next);
    },
    [agencyIds, searchParams, setSearchParams],
  );

  return { activeAgencyId, selectAgency };
}
