import { type CSSProperties, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { ProjectForm, type ProjectFormValues } from '@/client/lilka/components/molecules/ProjectForm';
import { ToastRenderer, useToast } from '@/client/lilka/components/molecules/Toast/Toast';
import { useProjects } from '@/client/lilka/hooks/useProjects';
import { t as uiText } from '@/client/lilka/i18n';

export interface ProjectActionsMenuProject {
  id: string;
  name: string;
  emoji?: string | null;
  description?: string | null;
  localFolderPath?: string | null;
  recordingsTtlDays?: number | null;
  workspaceKind?: string;
}

export interface ProjectActionsMenuProps {
  project: ProjectActionsMenuProject;
  /** Called after the project is successfully deleted. */
  onDeleted?: (projectId: string) => void;
  /** Horizontal alignment of the dropdown relative to the trigger. */
  align?: 'left' | 'right';
  /** Visual size of the trigger button. */
  size?: 'sm' | 'md';
  ariaLabel?: string;
}

const triggerStyle: CSSProperties = {
  display: 'grid',
  placeItems: 'center',
  border: '1px solid transparent',
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  borderRadius: 6,
  cursor: 'pointer',
  flexShrink: 0,
};

const menuStyle: CSSProperties = {
  position: 'absolute',
  top: 'calc(100% + 4px)',
  minWidth: 180,
  background: 'var(--lk-panel-solid)',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  boxShadow: '0 8px 24px rgba(0,0,0,0.28)',
  padding: 4,
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  zIndex: 60,
};

const menuItemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  width: '100%',
  padding: '8px 10px',
  borderRadius: 6,
  border: 0,
  background: 'transparent',
  color: 'var(--lk-fg)',
  fontSize: 12.5,
  fontWeight: 600,
  cursor: 'pointer',
  textAlign: 'left',
};

const editOverlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 1200,
  display: 'grid',
  placeItems: 'center',
  background: 'oklch(0.12 0.01 300 / 0.62)',
  padding: 16,
  overflow: 'auto',
};

const editCardStyle: CSSProperties = {
  width: 'min(540px, calc(100vw - 32px))',
  maxHeight: 'calc(100dvh - 32px)',
  overflow: 'auto',
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 12,
  display: 'flex',
  flexDirection: 'column',
  boxShadow: 'var(--lk-sh-pop)',
};

const editHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  padding: '14px 16px',
  borderBottom: '1px solid var(--lk-divider)',
  background: 'var(--lk-panel)',
};

const editBodyStyle: CSSProperties = {
  padding: 16,
  background: 'var(--lk-panel)',
};

/**
 * ProjectActionsMenu — kebab dropdown exposing edit (name, emoji, description,
 * local folder) and delete actions for a project. Self-contained: owns the
 * dropdown, the edit dialog (reusing `ProjectForm`) and the delete confirmation.
 */
export function ProjectActionsMenu({ project, onDeleted, align = 'right', size = 'sm', ariaLabel }: ProjectActionsMenuProps) {
  const { update, remove } = useProjects();
  const { toast, showSuccess, showError, hideToast } = useToast();
  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const handleEditSubmit = useCallback(
    (values: ProjectFormValues) => {
      update.mutate(
        {
          id: project.id,
          name: values.name,
          emoji: null,
          description: values.description ?? null,
          localFolderPath: values.localFolderPath ?? null,
          recordingsTtlDays: values.recordingsTtlDays ?? null,
        },
        {
          onSuccess: () => {
            setEditOpen(false);
            showSuccess(uiText('projects.project.updated.4d29d0'));
          },
          onError: (err) => showError(err.message ?? uiText('projects.failed.to.update.project.145765')),
        },
      );
    },
    [project.id, update, showError, showSuccess],
  );

  const handleConfirmDelete = useCallback(() => {
    remove.mutate(
      { id: project.id },
      {
        onSuccess: () => {
          setConfirmOpen(false);
          onDeleted?.(project.id);
        },
        onError: (err) => showError(err.message ?? uiText('projects.failed.to.delete.project.a658ab')),
      },
    );
  }, [project.id, remove, onDeleted, showError]);

  const triggerSize = size === 'md' ? 32 : 28;

  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        type="button"
        aria-label={ariaLabel ?? uiText('projects.actions.for.project.32f79b', { value0: project.name })}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title={uiText('code.project.actions.f5b7dc')}
        onClick={(e) => {
          e.stopPropagation();
          setMenuOpen((v) => !v);
        }}
        style={{ ...triggerStyle, width: triggerSize, height: triggerSize, background: menuOpen ? 'var(--lk-bg-2)' : 'transparent' }}
      >
        <Icon name="Dots" size="sm" />
      </button>

      {menuOpen && (
        <div role="menu" aria-label={uiText('projects.actions.for.project.32f79b', { value0: project.name })} style={{ ...menuStyle, [align]: 0 }}>
          {project.workspaceKind !== 'home' ? (
            <button
              type="button"
              role="menuitem"
              style={menuItemStyle}
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen(false);
                setEditOpen(true);
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = 'var(--lk-bg-2)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
              }}
            >
              <Icon name="Settings" size="sm" /> {uiText('projects.edit.project.69d197')}
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            style={{ ...menuItemStyle, color: 'var(--lk-danger, #ef4444)' }}
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(false);
              setConfirmOpen(true);
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'color-mix(in oklab, var(--lk-danger, #ef4444) 14%, transparent)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
            }}
          >
            <Icon name="Trash" size="sm" /> {uiText('projects.delete.project.05e1fb')}
          </button>
        </div>
      )}

      {editOpen && (
        <div style={editOverlayStyle}>
          <button
            type="button"
            aria-label={uiText('projects.close.editor.d40f3e')}
            tabIndex={-1}
            onClick={() => setEditOpen(false)}
            style={{ position: 'absolute', inset: 0, cursor: 'default', border: 0, background: 'transparent' }}
          />
          <section style={{ ...editCardStyle, position: 'relative', zIndex: 1 }} role="dialog" aria-modal="true" aria-labelledby={titleId}>
            <div style={editHeaderStyle}>
              <div id={titleId} style={{ minWidth: 0, fontSize: 14, fontWeight: 700, lineHeight: 1.35, color: 'var(--lk-fg)' }}>
                {uiText('projects.edit.project.69d197')}
              </div>
              <button
                type="button"
                aria-label={uiText('projects.close.editor.d40f3e')}
                onClick={() => setEditOpen(false)}
                style={{
                  display: 'grid',
                  placeItems: 'center',
                  width: 28,
                  height: 28,
                  border: '1px solid transparent',
                  borderRadius: 6,
                  background: 'transparent',
                  color: 'var(--lk-fg-3)',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <Icon name="X" size="sm" />
              </button>
            </div>
            <div style={editBodyStyle}>
              <ProjectForm
                initialValues={{
                  name: project.name,
                  description: project.description ?? '',
                  localFolderPath: project.localFolderPath ?? '',
                  recordingsTtlDays: project.recordingsTtlDays ?? null,
                }}
                onSubmit={handleEditSubmit}
                onCancel={() => setEditOpen(false)}
              />
            </div>
          </section>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmOpen}
        title={uiText('projects.delete.project.05e1fb')}
        message={uiText('projects.are.you.sure.you.want.to.delete.linked.fd793b', { value0: project.name })}
        confirmLabel={uiText('projects.delete.project.05e1fb')}
        variant="danger"
        isPending={remove.isPending}
        errorMessage={remove.error?.message ?? null}
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmOpen(false)}
      />

      <ToastRenderer toast={toast} hideToast={hideToast} />
    </div>
  );
}
