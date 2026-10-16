import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { AgencyConversationExecutionPanel } from '@/client/lilka/features/chat/components/AgencyConversationExecutionPanel/AgencyConversationExecutionPanel';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

export interface AgencyTaskHistoryModalProps {
  isOpen: boolean;
  agencyId: string;
  agencyName?: string | null;
  taskId: string;
  taskLabel?: string | null;
  projectId?: string | null;
  onClose: () => void;
  /** When true, renders inside the parent section instead of a viewport overlay. */
  inline?: boolean;
  /** Archived agency board: primary action becomes unarchive. */
  archivedView?: boolean;
}

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 1200,
  display: 'grid',
  placeItems: 'center',
  padding: '24px 16px',
  background: 'color-mix(in srgb, var(--lk-bg) 18%, transparent)',
  backdropFilter: 'blur(6px)',
};

const inlineOverlayStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  zIndex: 4,
  display: 'grid',
  placeItems: 'center',
  padding: 0,
  background: 'var(--lk-bg-solid)',
  backdropFilter: 'blur(6px)',
};

const dialogStyle: CSSProperties = {
  width: 'min(1180px, 96vw)',
  height: 'min(90vh, 980px)',
  maxHeight: 'calc(100% - 48px)',
  display: 'flex',
  flexDirection: 'column',
  borderRadius: 12,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  boxShadow: 'var(--lk-sh-3)',
  overflow: 'hidden',
};

const inlineDialogStyle: CSSProperties = {
  width: '100%',
  height: '100%',
  maxHeight: '100%',
  display: 'flex',
  flexDirection: 'column',
  borderRadius: 0,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-solid)',
  boxShadow: 'var(--lk-sh-3)',
  overflow: 'hidden',
};

const headerStyle: CSSProperties = {
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '15px 20px',
  borderBottom: '1px solid var(--lk-border-strong)',
  background: 'var(--lk-panel)',
};

const bodyStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
};

export function AgencyTaskHistoryModal({
  isOpen,
  agencyId,
  agencyName,
  taskId,
  taskLabel,
  projectId,
  onClose,
  inline = false,
  archivedView = false,
}: AgencyTaskHistoryModalProps) {
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const utils = trpc.useUtils();
  const deleteTask = trpc.taskRouter.deleteTask.useMutation({
    onSuccess: async () => {
      await utils.taskRouter.queryTasksByAgency.invalidate({ agencyId });
      setDeleteConfirmOpen(false);
      onClose();
    },
    onError: (error) => setDeleteError(error.message || uiText('projects.could.not.delete.the.task.7d359f')),
  });
  const archiveTask = trpc.taskRouter.updateTask.useMutation({
    onSuccess: async () => {
      await utils.taskRouter.queryTasksByAgency.invalidate({ agencyId });
      setArchiveConfirmOpen(false);
      onClose();
    },
    onError: (error) => setArchiveError(error.message || uiText('projects.could.not.archive.the.task.65101e')),
  });

  useEffect(() => {
    if (!isOpen) return;
    previouslyFocusedRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    return () => {
      previouslyFocusedRef.current?.focus();
      previouslyFocusedRef.current = null;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !deleteConfirmOpen && !archiveConfirmOpen) {
        event.preventDefault();
        onClose();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [archiveConfirmOpen, deleteConfirmOpen, isOpen, onClose]);

  if (!isOpen) return null;

  const panel = (
    <section ref={dialogRef} style={inline ? inlineDialogStyle : dialogStyle} role="dialog" aria-modal={true} aria-labelledby={titleId}>
      <div style={headerStyle}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            id={titleId}
            style={{ fontSize: 15, fontWeight: 700, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            {taskLabel?.trim() || uiText('projects.task.history.d3a7f4')}
          </div>
          {agencyName && (
            <div style={{ marginTop: 3, fontSize: 12.5, color: 'var(--lk-fg-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {agencyName}
            </div>
          )}
        </div>
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={archivedView ? uiText('components.unarchive.task.2a1804') : uiText('components.archive.task.753e03')}
          disabled={archiveTask.isPending}
          onClick={() => {
            setArchiveError(null);
            if (archivedView) {
              archiveTask.mutate({ id: taskId, archivedAt: null });
              return;
            }
            setArchiveConfirmOpen(true);
          }}
        >
          <Icon name="Archive" size="sm" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={uiText('projects.delete.task.cffdf6')}
          disabled={deleteTask.isPending}
          onClick={() => {
            setDeleteError(null);
            setDeleteConfirmOpen(true);
          }}
          style={{ color: 'var(--lk-err)' }}
        >
          <Icon name="Trash" size="sm" />
        </Button>
        <Button ref={closeButtonRef} variant="ghost" size="sm" iconOnly aria-label={uiText('projects.close.task.history.198966')} onClick={onClose}>
          <Icon name="X" size="sm" />
        </Button>
      </div>
      <div style={bodyStyle}>
        <AgencyConversationExecutionPanel agencyId={agencyId} agencyName={agencyName} linkedTaskId={taskId} projectId={projectId} hideKanbanLink hideHeader />
      </div>
      <ConfirmDialog
        isOpen={archiveConfirmOpen}
        title={uiText('projects.archive.this.task.caa40e')}
        message={uiText('projects.archive.the.task.will.leave.the.active.board.ef6bd4', {
          value0: taskLabel?.trim() || taskId,
          value1: agencyName ? uiText('projects.from.3fcc33', { value0: agencyName }) : '',
        })}
        confirmLabel={uiText('components.archive.task.753e03')}
        isPending={archiveTask.isPending}
        errorMessage={archiveError}
        onConfirm={() => archiveTask.mutate({ id: taskId, archivedAt: new Date() })}
        onCancel={() => {
          setArchiveConfirmOpen(false);
          setArchiveError(null);
        }}
      />
      <ConfirmDialog
        isOpen={deleteConfirmOpen}
        title={uiText('projects.delete.this.task.53b02a')}
        message={uiText('projects.delete.history.will.be.permanently.removed.and.active.e5cf52', {
          value0: taskLabel?.trim() || taskId,
          value1: agencyName ? uiText('projects.from.3fcc33', { value0: agencyName }) : '',
        })}
        confirmLabel={uiText('projects.delete.task.cffdf6')}
        isPending={deleteTask.isPending}
        errorMessage={deleteError}
        onConfirm={() => deleteTask.mutate({ id: taskId })}
        onCancel={() => {
          setDeleteConfirmOpen(false);
          setDeleteError(null);
        }}
      />
    </section>
  );

  if (inline) {
    return <div style={inlineOverlayStyle}>{panel}</div>;
  }

  // Sidebars use backdrop-filter, which otherwise contains position:fixed.
  // The viewport modal must escape their clipping and stacking context.
  return createPortal(<div style={overlayStyle}>{panel}</div>, document.body);
}
