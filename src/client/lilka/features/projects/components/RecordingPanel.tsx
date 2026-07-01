import { type CSSProperties, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Button } from '@/client/lilka/components/ui/button';
import { isElectron } from '@/client/lilka/lib/electron';
import type { DesktopSource } from '@/client/lilka/types/electron';
import { useMediaDevices } from '../hooks/useMediaDevices';
import { useRecordingSession } from '../hooks/useRecordingSession';
import { DesktopSourcePicker } from './DesktopSourcePicker';

const panelStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  padding: 12,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  background: 'var(--lk-bg-2)',
};
const recordingPanelStyle: CSSProperties = { ...panelStyle, border: '1px solid rgba(239, 68, 68, 0.6)', boxShadow: '0 0 0 1px rgba(239,68,68,0.25)' };
const panelHeaderStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' };
const timerStyle: CSSProperties = { fontFamily: 'monospace', fontSize: 13, color: 'var(--lk-fg-2)' };
const pulseStyle: CSSProperties = { width: 9, height: 9, borderRadius: '50%', background: '#ef4444', animation: 'lk-rec-pulse 1s infinite' };
const sectionLabelStyle: CSSProperties = { fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.4, color: 'var(--lk-fg-3)' };
const rowStyle: CSSProperties = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' };
const micItemStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--lk-fg)', cursor: 'pointer' };
const chipsStyle: CSSProperties = { display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 12, color: 'var(--lk-fg-2)' };
const chipStyle: CSSProperties = { padding: '2px 8px', background: 'var(--lk-bg-3)', borderRadius: 999, display: 'flex', alignItems: 'center', gap: 4 };
const errorStyle: CSSProperties = { fontSize: 12, color: 'var(--lk-err, #ef4444)' };

function formatDuration(ms: number) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return `${h > 0 ? `${h}:` : ''}${(m % 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;
}

export function RecordingPanel({ projectId, onRemove, onSaved }: { projectId: string; onRemove: () => void; onSaved?: (recordingId: string) => void }) {
  const { state, elapsedMs, error, displaySource, audioInputs, selectDisplay, toggleAudioInput, startRecording, stopRecording } = useRecordingSession(
    projectId,
    { onSaved },
  );
  const { audioDevices, permission, requestPermission } = useMediaDevices();
  const [pickerOpen, setPickerOpen] = useState(false);

  const electron = isElectron();
  const isRecording = state === 'recording';
  const isSaving = state === 'saving';
  const isBusy = isRecording || isSaving;
  const canRecord = electron ? displaySource !== null : true;
  const selectedAudioIds = new Set(audioInputs.map((input) => input.deviceId));

  const handleSelectSource = (source: DesktopSource) => {
    selectDisplay(source);
    setPickerOpen(false);
  };

  return (
    <div style={isRecording ? recordingPanelStyle : panelStyle}>
      <div style={panelHeaderStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {isRecording && <span style={pulseStyle} />}
          <span style={{ fontSize: 13, fontWeight: 600, color: isRecording ? '#ef4444' : 'var(--lk-fg)' }}>
            {isRecording ? 'Gravando' : isSaving ? 'Salvando…' : 'Nova sessão'}
          </span>
          {isRecording && <span style={timerStyle}>{formatDuration(elapsedMs)}</span>}
        </div>
        <button
          type="button"
          onClick={isRecording ? undefined : onRemove}
          disabled={isBusy}
          title={isBusy ? 'Pare a gravação antes de fechar' : 'Fechar'}
          style={{ background: 'none', border: 'none', cursor: isBusy ? 'not-allowed' : 'pointer', color: 'var(--lk-fg-3)', opacity: isBusy ? 0.4 : 1 }}
        >
          <Icon name="X" size="sm" />
        </button>
      </div>

      {!isBusy && (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={sectionLabelStyle}>Tela / Janela</span>
            <div style={rowStyle}>
              {electron ? (
                <Button variant="outline" size="sm" onClick={() => setPickerOpen(true)}>
                  <Icon name="Film" size="sm" /> {displaySource ? 'Trocar fonte' : 'Selecionar tela/janela'}
                </Button>
              ) : (
                <span style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>A tela será escolhida ao iniciar. Microfone é opcional.</span>
              )}
              {displaySource && (
                <span style={{ fontSize: 12, color: 'var(--lk-fg-2)' }}>
                  <Icon name={displaySource.isScreen ? 'Film' : 'Box'} size="sm" /> {displaySource.name}
                </span>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={sectionLabelStyle}>Microfones</span>
            {permission !== 'granted' ? (
              <Button variant="outline" size="sm" onClick={() => void requestPermission()}>
                <Icon name="Music" size="sm" /> Adicionar microfone
              </Button>
            ) : audioDevices.length === 0 ? (
              <span style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Nenhum microfone encontrado.</span>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {audioDevices.map((device) => (
                  <label key={device.deviceId} style={micItemStyle}>
                    <input
                      type="checkbox"
                      checked={selectedAudioIds.has(device.deviceId)}
                      onChange={() => toggleAudioInput({ deviceId: device.deviceId, label: device.label || `Microfone ${device.deviceId.slice(0, 6)}` })}
                    />
                    {device.label || `Microfone ${device.deviceId.slice(0, 6)}`}
                  </label>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {(isRecording || isSaving) && (
        <div style={chipsStyle}>
          {displaySource && (
            <span style={chipStyle}>
              <Icon name={displaySource.isScreen ? 'Film' : 'Box'} size="sm" /> {displaySource.name}
            </span>
          )}
          {audioInputs.map((input) => (
            <span key={input.deviceId} style={chipStyle}>
              <Icon name="Music" size="sm" /> {input.label}
            </span>
          ))}
        </div>
      )}

      {error && <span style={errorStyle}>{error}</span>}

      <div style={rowStyle}>
        {!isBusy ? (
          <Button variant="destructive" size="sm" onClick={() => void startRecording()} disabled={!canRecord}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: 'currentColor', marginRight: 6 }} /> Gravar
          </Button>
        ) : isRecording ? (
          <Button variant="outline" size="sm" onClick={() => void stopRecording()}>
            <span style={{ width: 10, height: 10, background: 'currentColor', marginRight: 6 }} /> Parar
          </Button>
        ) : (
          <span style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Processando o vídeo…</span>
        )}
      </div>

      {pickerOpen && <DesktopSourcePicker onSelect={handleSelectSource} onClose={() => setPickerOpen(false)} />}
    </div>
  );
}
