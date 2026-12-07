import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { focusFirstMenuItem, rovingFocusOnKeyDown } from '@/client/lilka/hooks/useRovingFocus';
import { t as uiText } from '@/client/lilka/i18n';
import { OPEN_RECORDING_MODAL_EVENT } from '@/client/lilka/lib/events';
import { projectWorkspacePath } from '@/client/lilka/lib/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';
import { globalRecordingSessionManager } from '../state/globalRecordingSessionManager';
import { Text } from '@/client/lilka/components/ui/text';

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

const sectionHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '8px 12px 4px',
};

const sectionTitleStyle: CSSProperties = {
  fontSize: 10.5,
  fontWeight: 700,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  color: 'var(--lk-fg-3)',
};

const rowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 12px',
};

const metaStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
};

const projectStyle: CSSProperties = {
  fontSize: 12.5,
  fontWeight: 650,
  color: 'var(--lk-fg)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const detailStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
};

const iconButtonStyle: CSSProperties = {
  width: 24,
  height: 24,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg-2)',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  padding: 0,
};

const stopButtonStyle: CSSProperties = {
  ...iconButtonStyle,
  color: '#ef4444',
  borderColor: 'color-mix(in oklab, #ef4444 35%, var(--lk-border))',
};

const newRecordingButtonStyle: CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 12px',
  border: 'none',
  background: 'transparent',
  color: 'var(--lk-accent)',
  fontSize: 12.5,
  fontWeight: 650,
  cursor: 'pointer',
  textAlign: 'left',
  transition: 'background 100ms ease',
};

const emptyStyle: CSSProperties = {
  padding: '8px 12px',
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
};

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
      <div style={sectionHeaderStyle}>
        <span style={sectionTitleStyle}>{uiText('components.recordings.af7ab8')}</span>
        {activeSnapshots.length > 0 ? (
          <Text as="span" size={11} tone="muted">
            {activeSnapshots.length} {uiText('components.active.fbaf94')}
          </Text>
        ) : null}
      </div>

      {activeSnapshots.length === 0 ? (
        <div style={emptyStyle}>{uiText('projects.no.recording.in.progress.645580')}</div>
      ) : (
        activeSnapshots.map((snapshot) => {
          const projectName = projectNames.get(snapshot.projectId) ?? uiText('console.project.a29580');
          const isSaving = snapshot.state === 'saving';
          const isPaused = snapshot.state === 'paused';

          return (
            <div key={snapshot.id} style={rowStyle}>
              <div style={metaStyle}>
                <button
                  type="button"
                  onClick={() => {
                    navigate(projectWorkspacePath(snapshot.projectId, 'harness'));
                    onNavigate?.();
                  }}
                  style={{ ...projectStyle, background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}
                  title={uiText('projects.open.d14d79', { value0: projectName })}
                >
                  {projectName}
                </button>
                <div style={detailStyle}>
                  <span>
                    {isSaving ? uiText('components.saving.87ef46') : isPaused ? uiText('components.paused.144ffd') : uiText('components.recording.afb1c4')}
                  </span>
                  {!isSaving ? <span style={{ fontFamily: 'monospace' }}>{formatDuration(snapshot.elapsedMs)}</span> : null}
                </div>
              </div>
              {!isSaving ? (
                <>
                  <Tooltip label={isPaused ? uiText('components.resume.daaa72') : uiText('projects.pause.8e0f5e')}>
                    <button
                      type="button"
                      style={iconButtonStyle}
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
                        <Icon name="PlayO" size="sm" style={{ width: 12, height: 12 }} />
                      ) : (
                        <span style={{ display: 'inline-flex', gap: 2, alignItems: 'center' }}>
                          <span style={{ width: 2, height: 10, background: 'currentColor', borderRadius: 1 }} />
                          <span style={{ width: 2, height: 10, background: 'currentColor', borderRadius: 1 }} />
                        </span>
                      )}
                    </button>
                  </Tooltip>
                  <Tooltip label={uiText('components.finish.e9de33')}>
                    <button
                      type="button"
                      style={stopButtonStyle}
                      aria-label={uiText('projects.finish.recording.a52a62', { value0: projectName })}
                      onClick={() => void globalRecordingSessionManager.stopRecording(snapshot.id)}
                    >
                      <Icon name="Square" size="sm" style={{ width: 11, height: 11 }} />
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
        style={newRecordingButtonStyle}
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

const dropdownMenuStyle: CSSProperties = {
  position: 'fixed',
  minWidth: 260,
  maxWidth: 340,
  maxHeight: 'min(520px, calc(100vh - 60px))',
  overflowY: 'auto',
  background: 'var(--lk-panel-solid)',
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 10,
  boxShadow: '0 12px 40px rgba(0,0,0,0.35)',
  padding: '4px 0',
  zIndex: 'var(--lk-z-dropdown)' as CSSProperties['zIndex'],
};

const activeBadgeStyle: CSSProperties = {
  position: 'absolute',
  top: -2,
  right: -2,
  minWidth: 14,
  height: 14,
  padding: '0 3px',
  borderRadius: 7,
  background: '#ef4444',
  color: 'white',
  fontSize: 9,
  fontWeight: 700,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxSizing: 'border-box',
};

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
    <div ref={wrapperRef} style={{ position: 'relative', display: 'inline-flex' }}>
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
          <Icon name="Video" size="sm" style={{ width: 15, height: 15, color: activeCount > 0 ? '#ef4444' : undefined }} />
          {activeCount > 0 ? <span style={activeBadgeStyle}>{activeCount > 9 ? '9+' : activeCount}</span> : null}
        </button>
      </Tooltip>

      {open && menuPos
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              style={{ ...dropdownMenuStyle, top: menuPos.top, left: menuPos.left }}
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
