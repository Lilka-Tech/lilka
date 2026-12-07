import { type CSSProperties, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { isElectron } from '@/client/lilka/lib/electron';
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
const hintStyle: CSSProperties = { fontSize: 11.5, color: 'var(--lk-fg-3)' };

function formatDuration(ms: number) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return `${h > 0 ? `${h}:` : ''}${(m % 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;
}

export function RecordingPanel({
  sessionId,
  projectId,
  onRemove,
  onSaved,
}: {
  sessionId: string;
  projectId: string;
  onRemove: () => void;
  onSaved?: (recordingId: string) => void;
}) {
  const {
    state,
    elapsedMs,
    error,
    displaySources,
    audioInputs,
    toggleDisplaySource,
    removeDisplaySource,
    toggleAudioInput,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
  } = useRecordingSession(sessionId, { projectId, onSaved });
  const { audioDevices, permission, requestPermission } = useMediaDevices();
  const [pickerOpen, setPickerOpen] = useState(false);

  const electron = isElectron();
  const isRecording = state === 'recording';
  const isPaused = state === 'paused';
  const isSaving = state === 'saving';
  const isBusy = isRecording || isPaused || isSaving;
  const canRecord = electron ? displaySources.length > 0 : true;
  const selectedAudioIds = useMemo(() => new Set(audioInputs.map((input) => input.deviceId)), [audioInputs]);
  const selectedDisplayIds = useMemo(() => new Set(displaySources.map((source) => source.id)), [displaySources]);

  return (
    <div style={isRecording || isPaused ? recordingPanelStyle : panelStyle}>
      <div style={panelHeaderStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {(isRecording || isPaused) && <span style={pulseStyle} />}
          <span style={{ fontSize: 13, fontWeight: 600, color: isRecording || isPaused ? '#ef4444' : 'var(--lk-fg)' }}>
            {isRecording
              ? uiText('components.recording.afb1c4')
              : isPaused
                ? uiText('components.paused.144ffd')
                : isSaving
                  ? uiText('components.saving.87ef46')
                  : uiText('projects.new.session.e3910c')}
          </span>
          {(isRecording || isPaused) && <span style={timerStyle}>{formatDuration(elapsedMs)}</span>}
        </div>
        <button
          type="button"
          onClick={isRecording || isPaused ? undefined : onRemove}
          disabled={isBusy}
          aria-label={isBusy ? uiText('projects.stop.recording.before.closing.088532') : uiText('components.close.7b2006')}
          title={isBusy ? uiText('projects.stop.recording.before.closing.088532') : uiText('components.close.7b2006')}
          style={{ background: 'none', border: 'none', cursor: isBusy ? 'not-allowed' : 'pointer', color: 'var(--lk-fg-3)', opacity: isBusy ? 0.4 : 1 }}
        >
          <Icon name="X" size="sm" />
        </button>
      </div>

      {!isBusy && (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={sectionLabelStyle}>{uiText('components.screens.windows.be9355')}</span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {electron ? (
                <>
                  <div style={rowStyle}>
                    <Button variant="default" size="sm" onClick={() => setPickerOpen(true)}>
                      <Icon name="Plus" size="sm" />{' '}
                      {displaySources.length > 0 ? uiText('projects.add.window.9ad674') : uiText('projects.select.screen.window.d890cc')}
                    </Button>
                    {displaySources.length > 1 ? <span style={hintStyle}>{uiText('projects.windows.will.be.composed.side.by.side.in.the.fd8017')}</span> : null}
                  </div>
                  {displaySources.length > 0 ? (
                    <div style={chipsStyle}>
                      {displaySources.map((source) => (
                        <Chip key={source.id} style={chipStyle}>
                          <Icon name={source.isScreen ? 'Film' : 'Box'} size="sm" /> {source.name}
                          <button
                            type="button"
                            onClick={() => removeDisplaySource(source.id)}
                            aria-label={uiText('projects.remove.4e5e5e', { value0: source.name })}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--lk-fg-3)', padding: 0, display: 'inline-flex' }}
                          >
                            <Icon name="X" size="sm" />
                          </button>
                        </Chip>
                      ))}
                    </div>
                  ) : (
                    <span style={hintStyle}>{uiText('projects.select.one.or.more.windows.to.include.in.the.65d32d')}</span>
                  )}
                </>
              ) : (
                <span style={hintStyle}>{uiText('projects.you.will.select.the.screen.when.recording.starts.you.3b8ea3')}</span>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={sectionLabelStyle}>{uiText('components.microphones.2096c4')}</span>
            <span style={hintStyle}>{uiText('projects.select.one.or.more.audio.inputs.9a52e1')}</span>
            {permission !== 'granted' ? (
              <Button variant="default" size="sm" onClick={() => void requestPermission()}>
                <Icon name="Music" size="sm" /> {uiText('components.allow.microphones.f822d9')}
              </Button>
            ) : audioDevices.length === 0 ? (
              <span style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>{uiText('projects.no.microphone.found.dd8734')}</span>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {audioDevices.map((device) => (
                  <label key={device.deviceId} style={micItemStyle}>
                    <input
                      type="checkbox"
                      checked={selectedAudioIds.has(device.deviceId)}
                      onChange={() =>
                        toggleAudioInput({
                          deviceId: device.deviceId,
                          label: device.label || uiText('projects.microphone.147eac', { value0: device.deviceId.slice(0, 6) }),
                        })
                      }
                    />
                    {device.label || uiText('projects.microphone.147eac', { value0: device.deviceId.slice(0, 6) })}
                  </label>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {(isRecording || isPaused || isSaving) && (
        <div style={chipsStyle}>
          {displaySources.map((source) => (
            <span key={source.id} style={chipStyle}>
              <Icon name={source.isScreen ? 'Film' : 'Box'} size="sm" /> {source.name}
            </span>
          ))}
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
          <Button variant="accent" size="sm" onClick={() => void startRecording()} disabled={!canRecord}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: 'currentColor', marginRight: 6 }} /> {uiText('components.record.802a5e')}
          </Button>
        ) : isRecording || isPaused ? (
          <>
            <Button variant="default" size="sm" onClick={() => (isPaused ? void resumeRecording() : pauseRecording())}>
              {isPaused ? (
                <>
                  <Icon name="PlayO" size="sm" /> {uiText('components.resume.daaa72')}
                </>
              ) : (
                <>
                  <span style={{ display: 'inline-flex', gap: 2, alignItems: 'center', marginRight: 6 }}>
                    <span style={{ width: 2, height: 10, background: 'currentColor', borderRadius: 1 }} />
                    <span style={{ width: 2, height: 10, background: 'currentColor', borderRadius: 1 }} />
                  </span>

                  {uiText('projects.pause.8e0f5e')}
                </>
              )}
            </Button>
            <Button variant="default" size="sm" onClick={() => void stopRecording()}>
              <Icon name="Square" size="sm" /> {uiText('components.finish.e9de33')}
            </Button>
          </>
        ) : (
          <span style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>{uiText('projects.processing.video.64015e')}</span>
        )}
      </div>

      {pickerOpen
        ? createPortal(
            <DesktopSourcePicker selectedSourceIds={selectedDisplayIds} onToggle={toggleDisplaySource} onClose={() => setPickerOpen(false)} />,
            document.body,
          )
        : null}
    </div>
  );
}
