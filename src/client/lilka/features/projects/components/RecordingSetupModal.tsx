import { useCallback, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { isElectron } from '@/client/lilka/lib/electron';
import { trpc } from '@/client/lilka/service';
import { useDesktopSources } from '../hooks/useDesktopSources';
import { useMediaDevices } from '../hooks/useMediaDevices';
import { globalRecordingSessionManager } from '../state/globalRecordingSessionManager';
import styles from './RecordingSetupModal.module.css';

interface RecordingSetupModalProps {
  projectId?: string;
  onClose: () => void;
}

export function RecordingSetupModal({ projectId: initialProjectId, onClose }: RecordingSetupModalProps) {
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

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={
        <span className={styles.titleRow}>
          <span className={styles.recDot} />
          {uiText('projects.new.recording.8ae8cd')}
        </span>
      }
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose}>
            {uiText('components.cancel.c111e0')}
          </Button>
          <button
            type="button"
            className={styles.recordButton}
            style={{ opacity: canStart ? 1 : 0.5, cursor: canStart ? 'pointer' : 'not-allowed' }}
            disabled={!canStart}
            onClick={handleStart}
          >
            <span className={styles.whiteDot} />

            {uiText('projects.start.recording.550bef')}
          </button>
        </>
      }
    >
      <div className={styles.body}>
        {/* Project selector */}
        <section>
          <div className={styles.sectionLabel}>{uiText('console.project.a29580')}</div>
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
            <div className={styles.sectionLabel}>{uiText('components.screens.and.windows.4a343a')}</div>
            {sources.loading ? (
              <Text as="div" size={12} tone="muted" className={styles.padded}>
                {uiText('projects.loading.available.sources.fc0b6f')}
              </Text>
            ) : desktopSources.error || !desktopSources.hasAccess || sources.sources.length === 0 ? (
              <Text as="div" role={desktopSources.error ? 'alert' : 'status'} size={12} tone="muted" className={styles.padded}>
                <p>
                  {uiText(
                    desktopSources.error ? 'recording.sources.error' : !desktopSources.hasAccess ? 'recording.sources.denied' : 'recording.sources.empty',
                  )}
                </p>
                <Button type="button" variant="ghost" size="sm" onClick={() => void desktopSources.refresh()}>
                  {uiText('recording.sources.retry')}
                </Button>
              </Text>
            ) : (
              <div className={styles.grid}>
                {sources.sources.map((source) => {
                  const selected = selectedSourceIds.has(source.id);
                  return (
                    <button
                      key={source.id}
                      type="button"
                      onClick={() => toggleSource(source.id)}
                      className={selected ? styles.sourceCardSelected : styles.sourceCard}
                    >
                      {source.thumbnail ? (
                        <img src={source.thumbnail} alt={source.name} className={styles.thumb} />
                      ) : (
                        <div className={styles.thumbPlaceholder}>
                          <Icon name={source.isScreen ? 'Film' : 'Box'} size="lg" />
                        </div>
                      )}
                      <span className={styles.sourceName}>{source.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          <section>
            <div className={styles.sectionLabel}>{uiText('components.screen.dd2f48')}</div>
            <Text as="div" size={12} tone="secondary" className={styles.paddedY}>
              {uiText('projects.the.browser.will.ask.you.to.select.a.screen.f62f92')}
            </Text>
          </section>
        )}

        {/* Microphones */}
        <section>
          <div className={styles.sectionLabel}>{uiText('components.microphones.2096c4')}</div>
          {permission !== 'granted' ? (
            <Button variant="default" size="sm" onClick={() => void requestPermission()}>
              <Icon name="Music" size="sm" /> {uiText('components.allow.microphone.access.09a134')}
            </Button>
          ) : audioDevices.length === 0 ? (
            <Text as="div" size={12} tone="muted" className={styles.padded}>
              {uiText('projects.no.microphone.found.dd8734')}
            </Text>
          ) : (
            <Stack gap={6}>
              {audioDevices.map((device) => {
                const selected = selectedMicIds.has(device.deviceId);
                return (
                  <button
                    key={device.deviceId}
                    type="button"
                    onClick={() => toggleMic(device.deviceId)}
                    className={selected ? styles.micRowSelected : styles.micRow}
                  >
                    <Icon name="Music" size="sm" style={{ color: selected ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />
                    <span className={styles.micLabel}>{device.label || uiText('projects.microphone.147eac', { value0: device.deviceId.slice(0, 6) })}</span>
                    {selected ? <Icon name="Check" size="sm" style={{ color: 'var(--lk-accent)' }} /> : null}
                  </button>
                );
              })}
            </Stack>
          )}
        </section>
      </div>
    </Dialog>
  );
}
