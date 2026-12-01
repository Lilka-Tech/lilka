import { type CSSProperties, useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useModalFocus } from '@/client/lilka/hooks/useModalFocus';
import { t as uiText } from '@/client/lilka/i18n';
import { isElectron } from '@/client/lilka/lib/electron';
import { trpc } from '@/client/lilka/service';
import { useDesktopSources } from '../hooks/useDesktopSources';
import { useMediaDevices } from '../hooks/useMediaDevices';
import { globalRecordingSessionManager } from '../state/globalRecordingSessionManager';

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 1200,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'rgba(0, 0, 0, 0.6)',
  backdropFilter: 'blur(8px)',
  padding: 24,
};

const modalStyle: CSSProperties = {
  width: 'min(680px, calc(100vw - 48px))',
  maxHeight: 'calc(100vh - 80px)',
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
  border: '1px solid var(--lk-border)',
  borderRadius: 16,
  overflow: 'hidden',
  boxShadow: '0 24px 80px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255,255,255,0.04) inset',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '16px 20px',
  borderBottom: '1px solid var(--lk-border)',
};

const titleStyle: CSSProperties = {
  fontSize: 15,
  fontWeight: 700,
  color: 'var(--lk-fg)',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
};

const bodyStyle: CSSProperties = {
  flex: 1,
  overflow: 'auto',
  padding: 20,
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
};

const sectionLabelStyle: CSSProperties = {
  fontSize: 11.5,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  color: 'var(--lk-fg-3)',
  marginBottom: 8,
};

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
  gap: 10,
};

const sourceCardStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  padding: 8,
  borderRadius: 10,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  cursor: 'pointer',
  transition: 'border-color 120ms ease, background 120ms ease, transform 80ms ease',
};

const sourceCardSelectedStyle: CSSProperties = {
  ...sourceCardStyle,
  border: '1px solid var(--lk-accent)',
  background: 'color-mix(in oklab, var(--lk-accent-soft) 60%, var(--lk-bg-2))',
  transform: 'scale(1.01)',
};

const thumbStyle: CSSProperties = {
  width: '100%',
  height: 90,
  objectFit: 'cover',
  borderRadius: 6,
  background: 'var(--lk-bg-3)',
};

const sourceNameStyle: CSSProperties = {
  fontSize: 11.5,
  fontWeight: 600,
  color: 'var(--lk-fg)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const micRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '8px 12px',
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  cursor: 'pointer',
  transition: 'border-color 120ms ease, background 120ms ease',
};

const micRowSelectedStyle: CSSProperties = {
  ...micRowStyle,
  border: '1px solid var(--lk-accent)',
  background: 'color-mix(in oklab, var(--lk-accent-soft) 40%, var(--lk-bg-2))',
};

const footerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: 10,
  padding: '14px 20px',
  borderTop: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
};

const recordButtonStyle: CSSProperties = {
  background: '#ef4444',
  color: '#fff',
  border: 'none',
  borderRadius: 8,
  padding: '8px 20px',
  fontSize: 13,
  fontWeight: 700,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 8,
  transition: 'background 120ms ease, transform 80ms ease',
};

interface RecordingSetupModalProps {
  projectId?: string;
  onClose: () => void;
}

const selectStyle: CSSProperties = {
  width: '100%',
  height: 36,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '0 10px',
  fontSize: 12.5,
  outline: 'none',
};

export function RecordingSetupModal({ projectId: initialProjectId, onClose }: RecordingSetupModalProps) {
  const modalRef = useModalFocus(true, onClose);
  const electron = isElectron();
  const { audioDevices, permission, requestPermission } = useMediaDevices();
  const desktopSources = useDesktopSources();
  const sources = electron ? desktopSources : { sources: [] as never[], loading: false };
  const [selectedSourceIds, setSelectedSourceIds] = useState<Set<string>>(new Set());
  const [selectedMicIds, setSelectedMicIds] = useState<Set<string>>(new Set());
  const [selectedProjectId, setSelectedProjectId] = useState<string>(initialProjectId ?? '');

  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const projects = projectsQuery.data ?? [];

  const toggleSource = useCallback((id: string) => {
    setSelectedSourceIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleMic = useCallback((deviceId: string) => {
    setSelectedMicIds((prev) => {
      const next = new Set(prev);
      if (next.has(deviceId)) next.delete(deviceId);
      else next.add(deviceId);
      return next;
    });
  }, []);

  const validSourceIds = new Set(sources.sources.map((source) => source.id));
  const canStart =
    (electron
      ? !desktopSources.loading && !desktopSources.error && desktopSources.hasAccess && [...selectedSourceIds].some((id) => validSourceIds.has(id))
      : true) && Boolean(selectedProjectId);

  const handleStart = useCallback(() => {
    if (!selectedProjectId || !canStart) return;
    const sessionId = globalRecordingSessionManager.createSession(selectedProjectId);
    // Configure sources on the session using the manager's API
    for (const id of selectedSourceIds) {
      const source = sources.sources.find((s) => s.id === id);
      if (source) globalRecordingSessionManager.toggleDisplaySource(sessionId, source);
    }
    for (const deviceId of selectedMicIds) {
      const device = audioDevices.find((d) => d.deviceId === deviceId);
      if (device) globalRecordingSessionManager.toggleAudioInput(sessionId, { deviceId, label: device.label || `Mic ${deviceId.slice(0, 6)}` });
    }
    // Start the actual recording
    void globalRecordingSessionManager.startRecording(sessionId);
    onClose();
  }, [canStart, selectedProjectId, selectedSourceIds, selectedMicIds, sources.sources, audioDevices, onClose]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    },
    [onClose],
  );

  return createPortal(
    // biome-ignore lint/a11y/noStaticElementInteractions: modal backdrop that closes on click/Escape; inner dialog holds the accessible role
    <div style={overlayStyle} onClick={onClose} onKeyDown={handleKeyDown} role="presentation">
      <div
        style={modalStyle}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        ref={modalRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={uiText('projects.configure.recording.f99d3d')}
      >
        <div style={headerStyle}>
          <div style={titleStyle}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#ef4444' }} />

            {uiText('projects.new.recording.8ae8cd')}
          </div>
          <Button variant="ghost" size="sm" iconOnly aria-label={uiText('components.close.7b2006')} onClick={onClose}>
            <Icon name="X" size="sm" />
          </Button>
        </div>

        <div style={bodyStyle}>
          {/* Project selector */}
          <section>
            <div style={sectionLabelStyle}>{uiText('console.project.a29580')}</div>
            <select
              className="lk-select lk-control-compact"
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              aria-label={uiText('components.select.project.3d8174')}
            >
              <option value="">{uiText('projects.select.a.project.6cf95c')}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </section>

          {/* Desktop Sources */}
          {electron ? (
            <section>
              <div style={sectionLabelStyle}>{uiText('components.screens.and.windows.4a343a')}</div>
              {sources.loading ? (
                <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', padding: 8 }}>{uiText('projects.loading.available.sources.fc0b6f')}</div>
              ) : desktopSources.error || !desktopSources.hasAccess || sources.sources.length === 0 ? (
                <div role={desktopSources.error ? 'alert' : 'status'} style={{ fontSize: 12, color: 'var(--lk-fg-3)', padding: 8 }}>
                  <p>
                    {uiText(
                      desktopSources.error ? 'recording.sources.error' : !desktopSources.hasAccess ? 'recording.sources.denied' : 'recording.sources.empty',
                    )}
                  </p>
                  <Button type="button" variant="ghost" size="sm" onClick={() => void desktopSources.refresh()}>
                    {uiText('recording.sources.retry')}
                  </Button>
                </div>
              ) : (
                <div style={gridStyle}>
                  {sources.sources.map((source) => {
                    const selected = selectedSourceIds.has(source.id);
                    return (
                      <button
                        key={source.id}
                        type="button"
                        onClick={() => toggleSource(source.id)}
                        style={selected ? sourceCardSelectedStyle : sourceCardStyle}
                      >
                        {source.thumbnail ? (
                          <img src={source.thumbnail} alt={source.name} style={thumbStyle} />
                        ) : (
                          <div style={{ ...thumbStyle, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <Icon name={source.isScreen ? 'Film' : 'Box'} size="lg" />
                          </div>
                        )}
                        <span style={sourceNameStyle}>{source.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          ) : (
            <section>
              <div style={sectionLabelStyle}>{uiText('components.screen.dd2f48')}</div>
              <div style={{ fontSize: 12, color: 'var(--lk-fg-2)', padding: '8px 0' }}>
                {uiText('projects.the.browser.will.ask.you.to.select.a.screen.f62f92')}
              </div>
            </section>
          )}

          {/* Microphones */}
          <section>
            <div style={sectionLabelStyle}>{uiText('components.microphones.2096c4')}</div>
            {permission !== 'granted' ? (
              <Button variant="default" size="sm" onClick={() => void requestPermission()}>
                <Icon name="Music" size="sm" /> {uiText('components.allow.microphone.access.09a134')}
              </Button>
            ) : audioDevices.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', padding: 8 }}>{uiText('projects.no.microphone.found.dd8734')}</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {audioDevices.map((device) => {
                  const selected = selectedMicIds.has(device.deviceId);
                  return (
                    <button key={device.deviceId} type="button" onClick={() => toggleMic(device.deviceId)} style={selected ? micRowSelectedStyle : micRowStyle}>
                      <Icon name="Music" size="sm" style={{ color: selected ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />
                      <span style={{ flex: 1, fontSize: 12.5, fontWeight: 500, color: 'var(--lk-fg)', textAlign: 'left' }}>
                        {device.label || uiText('projects.microphone.147eac', { value0: device.deviceId.slice(0, 6) })}
                      </span>
                      {selected ? <Icon name="Check" size="sm" style={{ color: 'var(--lk-accent)' }} /> : null}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <div style={footerStyle}>
          <Button variant="ghost" size="sm" onClick={onClose}>
            {uiText('components.cancel.c111e0')}
          </Button>
          <button
            type="button"
            style={{ ...recordButtonStyle, opacity: canStart ? 1 : 0.5, cursor: canStart ? 'pointer' : 'not-allowed' }}
            disabled={!canStart}
            onClick={handleStart}
          >
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#fff' }} />

            {uiText('projects.start.recording.550bef')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
