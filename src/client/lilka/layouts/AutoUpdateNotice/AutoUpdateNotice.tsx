import { useEffect, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { getElectronAPI } from '@/client/lilka/lib/electron';
import type { AutoUpdateState } from '@/client/lilka/types/electron';

const HIDDEN_STATES = new Set<AutoUpdateState['status']>(['unavailable', 'idle']);

export function updateCopy(state: AutoUpdateState): string {
  if (state.status === 'checking') return 'Buscando atualização…';
  if (state.status === 'downloading') return `Baixando atualização${state.percent === undefined ? '…' : ` · ${state.percent}%`}`;
  if (state.status === 'available') return state.version ? `Lilka ${state.version} disponível` : 'Atualização disponível';
  if (state.status === 'error') return state.message ?? 'Falha ao verificar atualização';
  if (state.status === 'installing') return 'Instalando atualização…';
  return state.version ? `Lilka ${state.version} pronto` : 'Atualização pronta';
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
          {restarting ? 'Reiniciando…' : 'Reiniciar para atualizar'}
        </button>
      ) : null}
      {state.status === 'available' ? (
        <button type="button" onClick={() => void getElectronAPI()?.downloadUpdate?.()}>
          Baixar
        </button>
      ) : null}
    </aside>
  );
}
