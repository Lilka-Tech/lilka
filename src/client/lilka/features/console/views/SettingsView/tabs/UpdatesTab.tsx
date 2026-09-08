import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { getElectronAPI } from '@/client/lilka/lib/electron';
import type { AutoUpdatePreferences, AutoUpdateState } from '@/client/lilka/types/electron';

export function UpdatesTab() {
  const [state, setState] = useState<AutoUpdateState>({ status: 'unavailable' });
  const [preferences, setPreferences] = useState<AutoUpdatePreferences | null>(null);
  const api = getElectronAPI();

  useEffect(() => {
    if (!api?.getAutoUpdateState || !api.getAutoUpdatePreferences || !api.onAutoUpdateState) return;
    void api
      .getAutoUpdateState()
      .then(setState)
      .catch((error) =>
        setState({ status: 'error', message: `Falha ao consultar atualizações do desktop: ${error instanceof Error ? error.message : String(error)}` }),
      );
    void api
      .getAutoUpdatePreferences()
      .then(setPreferences)
      .catch((error) =>
        setState({ status: 'error', message: `Falha ao consultar preferências do desktop: ${error instanceof Error ? error.message : String(error)}` }),
      );
    return api.onAutoUpdateState(setState);
  }, [api]);

  const update = async (patch: Partial<AutoUpdatePreferences>) => {
    if (!api?.updateAutoUpdatePreferences) return;
    setPreferences(await api.updateAutoUpdatePreferences(patch));
  };

  const disabledMessage =
    state.disabledReason === 'environment'
      ? 'Atualizações desabilitadas por LILKA_DISABLE_AUTO_UPDATE.'
      : state.disabledReason === 'development'
        ? 'Atualizações desabilitadas neste build de desenvolvimento.'
        : api?.isElectron
          ? 'O serviço de atualização ainda não está disponível neste aplicativo.'
          : 'Atualizações estão disponíveis apenas no aplicativo instalado.';

  return (
    <section style={{ maxWidth: 760, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ padding: 16, border: '1px solid var(--lk-border)', borderRadius: 10, background: 'var(--lk-panel)' }}>
        <strong>Atualizações do desktop</strong>
        <div style={{ marginTop: 8, color: 'var(--lk-fg-3)', fontSize: 12 }}>Versão atual: {api?.appVersion ?? 'indisponível'} · Canal estável</div>
        <div style={{ marginTop: 12, display: 'grid', gap: 6 }}>
          <InlineStatus compact tone={state.status === 'error' ? 'error' : state.status === 'ready' ? 'success' : undefined}>
            Estado: {state.status}
            {state.version ? ` · ${state.version}` : ''}
            {state.percent != null ? ` · ${state.percent}%` : ''}
          </InlineStatus>
          {state.status === 'unavailable' ? <InlineStatus compact>{disabledMessage}</InlineStatus> : null}
          {state.message ? (
            <InlineStatus compact tone="error">
              {state.message}
            </InlineStatus>
          ) : null}
          {state.lastCheckedAt ? (
            <span style={{ fontSize: 11, color: 'var(--lk-fg-4)' }}>Última verificação: {new Date(state.lastCheckedAt).toLocaleString()}</span>
          ) : null}
        </div>
      </div>

      {preferences ? (
        <div style={{ padding: 16, border: '1px solid var(--lk-border)', borderRadius: 10, display: 'grid', gap: 12 }}>
          <label className="lk-checkbox-label">
            <input
              className="lk-checkbox"
              type="checkbox"
              checked={preferences.checkAutomatically}
              onChange={(event) => void update({ checkAutomatically: event.target.checked })}
            />{' '}
            Verificar automaticamente
          </label>
          <label className="lk-checkbox-label">
            <input
              className="lk-checkbox"
              type="checkbox"
              checked={preferences.downloadAutomatically}
              onChange={(event) => void update({ downloadAutomatically: event.target.checked })}
            />{' '}
            Baixar automaticamente
          </label>
          <InlineStatus compact>A instalação sempre exige “Reiniciar para atualizar”; fechar o Lilka não instala silenciosamente.</InlineStatus>
        </div>
      ) : null}

      <div style={{ display: 'flex', gap: 8 }}>
        <Button
          size="sm"
          variant="ghost"
          disabled={!api?.checkForUpdates || state.status === 'checking' || state.status === 'unavailable'}
          onClick={() => void api?.checkForUpdates?.()}
        >
          Verificar agora
        </Button>
        {state.status === 'available' ? (
          <Button size="sm" variant="primary" onClick={() => void api?.downloadUpdate?.()}>
            Baixar atualização
          </Button>
        ) : null}
        {state.status === 'ready' ? (
          <Button size="sm" variant="primary" onClick={() => void api?.restartToUpdate?.()}>
            Reiniciar para atualizar
          </Button>
        ) : null}
      </div>
    </section>
  );
}
