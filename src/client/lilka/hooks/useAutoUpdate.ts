import { useCallback, useEffect, useState } from 'react';
import { getElectronAPI } from '@/client/lilka/lib/electron';
import type { AutoUpdateState } from '@/client/lilka/types/electron';

export interface AutoUpdateHookState {
  readonly state: AutoUpdateState;
  readonly version: string | undefined;
  readonly restarting: boolean;
  readonly restart: () => Promise<void>;
  readonly download: () => Promise<void>;
  readonly check: () => Promise<void>;
}

/**
 * Shared subscription to Electron desktop auto-update state so the Home sidebar
 * button, workspace notice, and Updates settings stay synchronized.
 */
export function useAutoUpdate(): AutoUpdateHookState {
  const [state, setState] = useState<AutoUpdateState>({ status: 'unavailable' });
  const [knownVersion, setKnownVersion] = useState<string | undefined>(undefined);
  const [restarting, setRestarting] = useState(false);

  const applyState = useCallback((next: AutoUpdateState) => {
    setState(next);
    if (next.version) setKnownVersion(next.version);
    if (next.status !== 'installing' && next.status !== 'ready') setRestarting(false);
  }, []);

  useEffect(() => {
    const api = getElectronAPI();
    if (!api?.getAutoUpdateState || !api.onAutoUpdateState) return;
    let active = true;
    void api.getAutoUpdateState().then((current) => {
      if (active) applyState(current);
    });
    const unsubscribe = api.onAutoUpdateState((next) => {
      if (active) applyState(next);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [applyState]);

  const restart = useCallback(async () => {
    const api = getElectronAPI();
    if (!api?.restartToUpdate) return;
    setRestarting(true);
    const accepted = await api.restartToUpdate();
    if (!accepted) setRestarting(false);
  }, []);

  const download = useCallback(async () => {
    await getElectronAPI()?.downloadUpdate?.();
  }, []);

  const check = useCallback(async () => {
    await getElectronAPI()?.checkForUpdates?.();
  }, []);

  return {
    state,
    version: state.version ?? knownVersion,
    restarting,
    restart,
    download,
    check,
  };
}
