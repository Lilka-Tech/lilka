import { useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { t } from '@/client/lilka/i18n';
import type { DesktopSource } from '@/client/lilka/types/electron';
import { historyCaptureStatusLabel } from '../historyCaptureStatus';

/** A surface is chosen only through an explicit user action; listing never starts capture. */
export function HistoryCaptureControls({ editable }: { editable: boolean }) {
  const [sources, setSources] = useState<DesktopSource[]>([]);
  const [selected, setSelected] = useState('');
  const selectionTouched = useRef(false);
  const selectionHydrated = useRef(false);
  const [status, setStatus] = useState<string>();
  const [error, setError] = useState('');
  const [statusError, setStatusError] = useState('');
  const lifecycle = useRef({ active: true, generation: 0, busy: false, reading: false });
  const [busy, setBusy] = useState(false);
  const bridge = window.electronAPI;
  const available = !!bridge?.getDesktopSources && !!bridge?.selectHistorySurface;
  useEffect(() => {
    const bridge = window.electronAPI;
    const state = lifecycle.current;
    state.active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    const poll = async () => {
      const generation = state.generation;
      try {
        if (!state.busy && !state.reading && bridge?.getHistoryCaptureStatus) {
          state.reading = true;
          try {
            const value = await bridge.getHistoryCaptureStatus();
            if (!disposed && state.active && generation === state.generation) {
              if (!selectionHydrated.current) {
                selectionHydrated.current = true;
                if (!selectionTouched.current) setSelected(value.surfaceId ?? '');
              }
              setStatus(value.state);
              setStatusError(value.statusDeliveryError ? historyCaptureStatusLabel('error') : '');
            }
          } finally {
            state.reading = false;
          }
        }
      } catch (reason) {
        if (!disposed && state.active && generation === state.generation) setStatusError(String(reason));
      } finally {
        // Schedule after completion: at most one status read can be in flight.
        if (!disposed && state.active && bridge?.getHistoryCaptureStatus) timer = setTimeout(() => void poll(), 5_000);
      }
    };
    void poll();
    return () => {
      disposed = true;
      state.active = false;
      state.generation += 1;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, []);
  const perform = async (operation: (current: () => boolean) => Promise<void>) => {
    const state = lifecycle.current;
    selectionTouched.current = true;
    const generation = ++state.generation;
    const current = () => state.active && state.generation === generation;
    state.busy = true;
    setBusy(true);
    setError('');
    try {
      await operation(current);
    } catch (reason) {
      if (current()) setError(String(reason));
    } finally {
      if (current()) {
        state.busy = false;
        setBusy(false);
      }
    }
  };
  return (
    <fieldset disabled={!editable || busy || !available} style={{ minWidth: 0 }}>
      <legend>{t('history.controls.surface')}</legend>
      {!available ? <p>{t('history.controls.desktopOnly')}</p> : null}
      <p role="status">{historyCaptureStatusLabel(status)}</p>
      {error || statusError ? <p role="alert">{error || statusError}</p> : null}
      <Button
        onClick={() =>
          void perform(async (current) => {
            if (!bridge?.getDesktopSources) return;
            const sources = await bridge.getDesktopSources();
            if (current()) setSources(sources);
          })
        }
      >
        {t('history.controls.listSurfaces')}
      </Button>
      <select
        aria-label={t('history.controls.surface')}
        value={selected}
        onChange={(event) => {
          selectionTouched.current = true;
          setSelected(event.target.value);
        }}
        style={{ maxWidth: '100%' }}
      >
        <option value="">{t('history.controls.choose')}</option>
        {selected && !sources.some((source) => source.id === selected) ? (
          <option value={selected}>
            {t('history.controls.surface')}: {selected}
          </option>
        ) : null}
        {sources.map((source) => (
          <option key={source.id} value={source.id}>
            {source.name}
          </option>
        ))}
      </select>
      <Button
        disabled={!selected}
        onClick={() =>
          void perform(async (current) => {
            if (!bridge?.selectHistorySurface) return;
            const result = await bridge.selectHistorySurface(selected);
            if (current()) {
              setStatus(result.state);
              setSelected(result.surfaceId ?? '');
            }
          })
        }
      >
        {t('history.controls.applySurface')}
      </Button>
      <Button
        onClick={() =>
          void perform(async (current) => {
            if (!bridge?.selectHistorySurface) return;
            const result = await bridge.selectHistorySurface(null);
            if (current()) {
              setStatus(result.state);
              setSelected(result.surfaceId ?? '');
            }
          })
        }
      >
        {t('history.controls.pause')}
      </Button>
    </fieldset>
  );
}
