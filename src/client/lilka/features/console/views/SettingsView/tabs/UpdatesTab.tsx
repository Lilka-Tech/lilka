import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { getElectronAPI } from '@/client/lilka/lib/electron';
import type { AutoUpdatePreferences, AutoUpdateState } from '@/client/lilka/types/electron';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';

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
        setState({
          status: 'error',
          message: uiText('console.could.not.check.desktop.updates.a9ad3b', { value0: error instanceof Error ? error.message : String(error) }),
        }),
      );
    void api
      .getAutoUpdatePreferences()
      .then(setPreferences)
      .catch((error) =>
        setState({
          status: 'error',
          message: uiText('console.could.not.load.desktop.preferences.a7339a', { value0: error instanceof Error ? error.message : String(error) }),
        }),
      );
    return api.onAutoUpdateState(setState);
  }, [api]);

  const update = async (patch: Partial<AutoUpdatePreferences>) => {
    if (!api?.updateAutoUpdatePreferences) return;
    setPreferences(await api.updateAutoUpdatePreferences(patch));
  };

  const disabledMessage =
    state.disabledReason === 'environment'
      ? uiText('console.updates.are.disabled.by.lilka.disable.auto.update.9e22a1')
      : state.disabledReason === 'development'
        ? uiText('console.updates.are.disabled.in.this.development.build.e4819c')
        : api?.isElectron
          ? uiText('console.the.update.service.is.not.yet.available.in.this.642672')
          : uiText('console.updates.are.available.only.in.the.installed.app.655610');

  return (
    <section style={{ maxWidth: 760, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <Panel as="div" radius={10} padding={16}>
        <strong>{uiText('console.desktop.updates.322448')}</strong>
        <Text as="div" size={12} tone="muted" style={{ marginTop: 8 }}>
          {uiText('console.current.version.78784b')} {api?.appVersion ?? uiText('console.unavailable.e451e5')} {uiText('console.stable.channel.cd4b38')}
        </Text>
        <div style={{ marginTop: 12, display: 'grid', gap: 6 }}>
          <InlineStatus compact tone={state.status === 'error' ? 'error' : state.status === 'ready' ? 'success' : undefined}>
            {uiText('components.status.d25c1e')} {state.status}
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
            <Text as="span" size={11} tone="subtle">
              {uiText('console.last.checked.05db4e')} {new Date(state.lastCheckedAt).toLocaleString(UI_LOCALE)}
            </Text>
          ) : null}
        </div>
      </Panel>

      {preferences ? (
        <div style={{ padding: 16, border: '1px solid var(--lk-border)', borderRadius: 10, display: 'grid', gap: 12 }}>
          <label className="lk-checkbox-label">
            <input
              className="lk-checkbox"
              type="checkbox"
              checked={preferences.checkAutomatically}
              onChange={(event) => void update({ checkAutomatically: event.target.checked })}
            />{' '}
            {uiText('components.check.automatically.13104d')}
          </label>
          <label className="lk-checkbox-label">
            <input
              className="lk-checkbox"
              type="checkbox"
              checked={preferences.downloadAutomatically}
              onChange={(event) => void update({ downloadAutomatically: event.target.checked })}
            />{' '}
            {uiText('components.download.automatically.f38a94')}
          </label>
          <InlineStatus compact>{uiText('console.installation.always.requires.restart.to.update.closing.lilka.never.54b85e')}</InlineStatus>
        </div>
      ) : null}

      <Inline gap={8} align="stretch">
        <Button
          size="sm"
          variant="ghost"
          disabled={!api?.checkForUpdates || state.status === 'checking' || state.status === 'unavailable'}
          onClick={() => void api?.checkForUpdates?.()}
        >
          {uiText('components.check.now.8b60bd')}
        </Button>
        {state.status === 'available' ? (
          <Button size="sm" variant="primary" onClick={() => void api?.downloadUpdate?.()}>
            {uiText('console.download.update.71552b')}
          </Button>
        ) : null}
        {state.status === 'ready' ? (
          <Button size="sm" variant="primary" onClick={() => void api?.restartToUpdate?.()}>
            {uiText('console.restart.to.update.9d8427')}
          </Button>
        ) : null}
      </Inline>
    </section>
  );
}
