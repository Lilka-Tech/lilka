import { useEffect, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { getElectronAPI } from '@/client/lilka/lib/electron';
import type { AutoUpdateState } from '@/client/lilka/types/electron';

const HIDDEN_STATES = new Set<AutoUpdateState['status']>(['unavailable', 'idle']);

export function updateCopy(state: AutoUpdateState): string {
  if (state.status === 'checking') return uiText('layouts.checking.for.updates.7bdec8');
  if (state.status === 'downloading')
    return uiText('layouts.downloading.update.20acdb', { value0: state.percent === undefined ? '…' : ` · ${state.percent}%` });
  if (state.status === 'available')
    return state.version ? uiText('layouts.lilka.available.eb3dc7', { value0: state.version }) : uiText('layouts.update.available.4e846e');
  if (state.status === 'error') return state.message ?? uiText('layouts.failed.to.check.for.updates.4a13f3');
  if (state.status === 'installing') return uiText('layouts.installing.update.f989cb');
  return state.version ? uiText('layouts.lilka.ready.4a749c', { value0: state.version }) : uiText('layouts.update.ready.c313c8');
}

export function AutoUpdateNotice() {
  const [state, setState] = useState<AutoUpdateState>({ status: 'unavailable' });
  const [restarting, setRestarting] = useState(false);

  useEffect(() => {
    const api = getElectronAPI();
    if (!api?.getAutoUpdateState || !api.onAutoUpdateState) return;
    let active = true;
    void api.getAutoUpdateState().then((current) => active && setState(current));
    const unsubscribe = api.onAutoUpdateState((next) => active && setState(next));
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  if (HIDDEN_STATES.has(state.status)) return null;
  const ready = state.status === 'ready';

  const restart = async () => {
    const api = getElectronAPI();
    if (!api?.restartToUpdate) return;
    setRestarting(true);
    const accepted = await api.restartToUpdate();
    if (!accepted) setRestarting(false);
  };

  return (
    <aside className="lk-auto-update-notice" aria-live="polite" aria-busy={!ready} data-status={state.status}>
      <Icon name={ready ? 'Check' : 'Download'} size="sm" aria-hidden="true" />
      <span>{updateCopy(state)}</span>
      {ready ? (
        <button type="button" onClick={restart} disabled={restarting}>
          {restarting ? uiText('components.restarting.3062e5') : uiText('console.restart.to.update.9d8427')}
        </button>
      ) : null}
      {state.status === 'available' ? (
        <button type="button" onClick={() => void getElectronAPI()?.downloadUpdate?.()}>
          {uiText('components.download.aaf7c7')}
        </button>
      ) : null}
    </aside>
  );
}
