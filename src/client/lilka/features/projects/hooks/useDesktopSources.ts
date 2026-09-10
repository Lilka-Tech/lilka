import { useCallback, useEffect, useState } from 'react';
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
  const [sources, setSources] = useState<DesktopSource[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasAccess, setHasAccess] = useState(true);

  const refresh = useCallback(async () => {
    if (!supported) return;
    setLoading(true);
    setError(null);
    try {
      const access = await hasScreenAccess();
      setHasAccess(access);
      setSources(access ? await getDesktopSources() : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : uiText('projects.could.not.list.screens.54b8dc'));
    } finally {
      setLoading(false);
    }
  }, [supported]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { sources, loading, error, hasAccess, supported, refresh };
}
