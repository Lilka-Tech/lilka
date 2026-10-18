import { useCallback, useEffect, useRef, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { getDesktopSources, hasScreenAccess, isElectron } from '@/client/lilka/lib/electron';
import type { DesktopSource } from '@/client/lilka/types/electron';

interface UseDesktopSourcesResult {
  sources: DesktopSource[];
  loading: boolean;
  error: string | null;
  hasAccess: boolean;
  supported: boolean;
  refresh: () => Promise<void>;
}

/**
 * Lists capturable screens and windows in Electron. Outside Electron the
 * native list is unavailable, so callers fall back to `getDisplayMedia`.
 */
export function useDesktopSources(): UseDesktopSourcesResult {
  const supported = isElectron();
  const requestGeneration = useRef(0);
  const mounted = useRef(true);
  const [sources, setSources] = useState<DesktopSource[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasAccess, setHasAccess] = useState(true);

  const refresh = useCallback(async () => {
    if (!supported || !mounted.current) return;
    const generation = ++requestGeneration.current;
    setLoading(true);
    setError(null);
    try {
      const access = await hasScreenAccess();
      if (!mounted.current || generation !== requestGeneration.current) return;
      const nextSources = access ? await getDesktopSources() : [];
      if (!mounted.current || generation !== requestGeneration.current) return;
      setHasAccess(access);
      setSources(nextSources);
    } catch (err) {
      if (!mounted.current || generation !== requestGeneration.current) return;
      setSources([]);
      setError(err instanceof Error ? err.message : uiText('projects.could.not.list.screens.54b8dc'));
    } finally {
      if (mounted.current && generation === requestGeneration.current) setLoading(false);
    }
  }, [supported]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    const onFocus = () => {
      void refresh();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      mounted.current = false;
      requestGeneration.current++;
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  return { sources, loading, error, hasAccess, supported, refresh };
}
