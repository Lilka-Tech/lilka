import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { Text } from '@/client/lilka/components/ui/text';
import { focusFirstMenuItem, rovingFocusOnKeyDown } from '@/client/lilka/hooks/useRovingFocus';
import { t as uiText } from '@/client/lilka/i18n';
import { OPEN_RECORDING_MODAL_EVENT } from '@/client/lilka/lib/events';
import { projectWorkspacePath } from '@/client/lilka/lib/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';
import { globalRecordingSessionManager } from '../state/globalRecordingSessionManager';
import styles from './ActiveRecordingsMenu.module.css';

function useRecordingManagerVersion() {
  return useSyncExternalStore(
    (listener) => globalRecordingSessionManager.subscribe(listener),
    () => globalRecordingSessionManager.getVersion(),
    () => 0,
  );
}

function formatDuration(ms: number) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  return `${h > 0 ? `${h}:` : ''}${(m % 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;
}

/** Live recording state + helpers, shared by the project switcher dropdown. */
export function useActiveRecordings() {
  useRecordingManagerVersion();
  const activeSnapshots = globalRecordingSessionManager.getActiveSnapshots();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 60_000 });

  const projectNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const project of projectsQuery.data ?? []) {
      map.set(project.id, project.name);
    }
    return map;
  }, [projectsQuery.data]);

  const openNewRecording = () => {
    window.dispatchEvent(new CustomEvent(OPEN_RECORDING_MODAL_EVENT));
  };

  return { activeSnapshots, projectNames, openNewRecording };
}

/**
 * Embeddable "Gravações" section (rows + new-recording action) meant to render
 * inside the project switcher dropdown menu. No outer panel wrapper of its own.
 */
export function RecordingsMenuSection({ onNavigate }: { onNavigate?: () => void }) {
  const { activeSnapshots, projectNames, openNewRecording } = useActiveRecordings();
  const navigate = useNavigate();

  return (
    <div>
      <div className={styles.sectionHeader}>
        <span className={styles.sectionTitle}>{uiText('components.recordings.af7ab8')}</span>
        {activeSnapshots.length > 0 ? (
          <Text as="span" size={11} tone="muted">
            {activeSnapshots.length} {uiText('components.active.fbaf94')}
          </Text>
        ) : null}
      </div>

      {activeSnapshots.length === 0 ? (
        <div className={styles.empty}>{uiText('projects.no.recording.in.progress.645580')}</div>
      ) : (
        activeSnapshots.map((snapshot) => {
          const projectName = projectNames.get(snapshot.projectId) ?? uiText('console.project.a29580');
          const isSaving = snapshot.state === 'saving';
          const isPaused = snapshot.state === 'paused';

          return (
            <div key={snapshot.id} className={styles.row}>
              <div className={styles.meta}>
                <button
                  type="button"
                  onClick={() => {
                    navigate(projectWorkspacePath(snapshot.projectId, 'harness'));
                    onNavigate?.();
                  }}
                  className={styles.projectButton}
                  title={uiText('projects.open.d14d79', { value0: projectName })}
                >
                  {projectName}
                </button>
                <div className={styles.detail}>
                  <span>
                    {isSaving ? uiText('components.saving.87ef46') : isPaused ? uiText('components.paused.144ffd') : uiText('components.recording.afb1c4')}
                  </span>
                  {!isSaving ? <span className={styles.mono}>{formatDuration(snapshot.elapsedMs)}</span> : null}
                </div>
              </div>
              {!isSaving ? (
                <>
                  <Tooltip label={isPaused ? uiText('components.resume.daaa72') : uiText('projects.pause.8e0f5e')}>
                    <button
                      type="button"
                      className={styles.iconButton}
                      aria-label={
                        isPaused
                          ? uiText('projects.resume.recording.1a23e8', { value0: projectName })
                          : uiText('projects.pause.recording.a52e1a', { value0: projectName })
                      }
                      onClick={() =>
                        isPaused ? globalRecordingSessionManager.resumeRecording(snapshot.id) : globalRecordingSessionManager.pauseRecording(snapshot.id)
                      }
                    >
                      {isPaused ? (
                        <Icon name="PlayO" size="sm" className={styles.icon12} />
                      ) : (
                        <span className={styles.pauseGlyph}>
                          <span className={styles.pauseBar} />
                          <span className={styles.pauseBar} />
                        </span>
                      )}
                    </button>
                  </Tooltip>
                  <Tooltip label={uiText('components.finish.e9de33')}>
                    <button
                      type="button"
                      className={`${styles.iconButton} ${styles.stopButton}`}
                      aria-label={uiText('projects.finish.recording.a52a62', { value0: projectName })}
                      onClick={() => void globalRecordingSessionManager.stopRecording(snapshot.id)}
                    >
                      <Icon name="Square" size="sm" className={styles.icon11} />
                    </button>
                  </Tooltip>
                </>
              ) : null}
            </div>
          );
        })
      )}

      <button
        type="button"
        className={styles.newRecordingButton}
        onClick={() => {
          openNewRecording();
          onNavigate?.();
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = 'var(--lk-bg-2)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = 'transparent';
        }}
      >
        <Icon name="Plus" size="sm" />

        {uiText('projects.new.recording.7353bb')}
      </button>
    </div>
  );
}

/**
 * Standalone recordings dropdown for the Electron titlebar. Renders a record-icon
 * trigger with an active-count badge and the shared `RecordingsMenuSection` in a portal.
 */
export function RecordingsDropdown() {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const { activeSnapshots } = useActiveRecordings();

  const toggle = useCallback(() => {
    setOpen((prev) => {
      const next = !prev;
      if (next && triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        setMenuPos({ top: rect.bottom + 6, left: Math.max(8, rect.right - 280) });
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (wrapperRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const activeCount = activeSnapshots.length;

  useEffect(() => {
    if (open) focusFirstMenuItem(menuRef.current);
  }, [open]);

  return (
    <div ref={wrapperRef} className={styles.wrapper}>
      <Tooltip label={uiText('components.recordings.af7ab8')}>
        <button
          ref={triggerRef}
          type="button"
          className="lk-electron-titlebar__item"
          aria-label={uiText('components.recordings.af7ab8')}
          aria-haspopup="menu"
          aria-expanded={open}
          onMouseDown={(event) => event.preventDefault()}
          onClick={toggle}
        >
          <Icon name="Video" size="sm" className={styles.triggerIcon} style={{ color: activeCount > 0 ? '#ef4444' : undefined }} />
          {activeCount > 0 ? <span className={styles.activeBadge}>{activeCount > 9 ? '9+' : activeCount}</span> : null}
        </button>
      </Tooltip>

      {open && menuPos
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              className={styles.dropdownMenu}
              style={{ top: menuPos.top, left: menuPos.left }}
              aria-label={uiText('components.recordings.af7ab8')}
              onKeyDown={(event) => rovingFocusOnKeyDown(event)}
            >
              <RecordingsMenuSection onNavigate={() => setOpen(false)} />
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
