import type { CSSProperties } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { t as uiText } from '@/client/lilka/i18n';

const GLOBAL_SCOPE_SENTINEL = '__global_dotagents__';

export interface ProjectPickerDialogProps {
  title?: string;
  description?: string;
  onSelect: (projectId: string) => void;
  onSelectGlobal?: () => void;
  allowGlobal?: boolean;
  globalLabel?: string;
  globalDescription?: string;
  onClose: () => void;
  /** When true the dialog is in a pending state (e.g. copying). */
  isPending?: boolean;
}

const OVERLAY_Z_INDEX = 70;

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.45)',
  display: 'grid',
  placeItems: 'center',
  padding: 'max(8px, env(safe-area-inset-top)) max(8px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) max(8px, env(safe-area-inset-left))',
  overflow: 'auto',
  zIndex: OVERLAY_Z_INDEX,
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

const modalStyle: CSSProperties = {
  width: 'min(440px, 100%)',
  maxWidth: 'calc(100vw - 16px)',
  maxHeight: 'calc(100dvh - 16px)',
  minHeight: 0,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  boxShadow: 'var(--lk-sh-pop)',
  display: 'flex',
  flexDirection: 'column',
  position: 'relative',
  overflow: 'hidden',
  outline: 'none',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '14px 16px',
  borderBottom: '1px solid var(--lk-border)',
};

const listStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  maxHeight: 320,
  overflowY: 'auto',
  padding: 8,
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
};

const itemStyle = (selected: boolean): CSSProperties => ({
  width: '100%',
  border: selected ? '1px solid var(--lk-accent)' : '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: '10px 12px',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'var(--lk-ff)',
  color: 'var(--lk-fg)',
  background: selected ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
});

const footerStyle: CSSProperties = {
  padding: 12,
  borderTop: '1px solid var(--lk-border)',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  justifyContent: 'flex-end',
};

export function ProjectPickerDialog({
  title = uiText('components.select.project.3d8174'),
  description,
  onSelect,
  onSelectGlobal,
  allowGlobal = false,
  globalLabel = 'Global (~/.agents)',
  globalDescription = 'Disponível para todos os projetos em ~/.agents',
  onClose,
  isPending = false,
}: ProjectPickerDialogProps) {
  const { projects, isLoading } = useProjects();
  const [selectedId, setSelectedId] = useState<string | null>(allowGlobal ? GLOBAL_SCOPE_SENTINEL : null);
  const dialogRef = useRef<HTMLDivElement>(null);

  // Auto-select when there is only one project (and global is not offered)
  useEffect(() => {
    if (!allowGlobal && projects.length === 1 && !selectedId) {
      setSelectedId(projects[0].id);
    }
  }, [allowGlobal, projects, selectedId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isPending) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isPending, onClose]);

  const handleConfirm = () => {
    if (!selectedId) return;
    if (selectedId === GLOBAL_SCOPE_SENTINEL && allowGlobal) {
      onSelectGlobal?.();
      return;
    }
    onSelect(selectedId);
  };

  return (
    <div style={backdropStyle}>
      <button type="button" aria-label={uiText('components.close.7b2006')} onClick={onClose} disabled={isPending} tabIndex={-1} style={backdropButtonStyle} />
      <div ref={dialogRef} style={modalStyle} role="dialog" aria-modal="true" aria-labelledby="project-picker-title" tabIndex={-1}>
        <div style={headerStyle}>
          <Icon name="Folder" size="sm" aria-hidden="true" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div id="project-picker-title" style={{ fontSize: 13, fontWeight: 600 }}>
              {title}
            </div>
            {description && <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 2 }}>{description}</div>}
          </div>
          <Button variant="ghost" size="sm" iconOnly aria-label={uiText('components.close.7b2006')} onClick={onClose} disabled={isPending}>
            <Icon name="X" size="sm" aria-hidden="true" />
          </Button>
        </div>

        <div style={listStyle}>
          {allowGlobal && (
            <button
              type="button"
              onClick={() => setSelectedId(GLOBAL_SCOPE_SENTINEL)}
              style={itemStyle(selectedId === GLOBAL_SCOPE_SENTINEL)}
              aria-pressed={selectedId === GLOBAL_SCOPE_SENTINEL}
            >
              <span style={{ fontSize: 16 }}>
                <Icon name="Web" size="sm" />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{globalLabel}</div>
                <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {globalDescription}
                </div>
              </div>
            </button>
          )}
          {isLoading && (
            <div style={{ padding: 16, color: 'var(--lk-fg-3)', fontSize: 12, textAlign: 'center' }}>{uiText('components.loading.projects.38fcd6')}</div>
          )}
          {!isLoading && !allowGlobal && projects.length === 0 && (
            <div style={{ padding: 16, color: 'var(--lk-fg-3)', fontSize: 12, textAlign: 'center' }}>{uiText('components.no.projects.found.4156e4')}</div>
          )}
          {projects.map((project) => (
            <button
              key={project.id}
              type="button"
              onClick={() => setSelectedId(project.id)}
              style={itemStyle(selectedId === project.id)}
              aria-pressed={selectedId === project.id}
            >
              <span style={{ fontSize: 16 }}>
                <Icon name="Folder" size="sm" />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{project.name}</div>
                {project.description && (
                  <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {project.description}
                  </div>
                )}
              </div>
            </button>
          ))}
        </div>

        <div style={footerStyle}>
          <Button size="sm" onClick={onClose} disabled={isPending}>
            {uiText('components.cancel.c111e0')}
          </Button>
          <Button variant="primary" size="sm" onClick={handleConfirm} disabled={!selectedId || isPending}>
            {isPending ? uiText('components.processing.53acce') : uiText('components.confirm.81b4b6')}
          </Button>
        </div>
      </div>
    </div>
  );
}
