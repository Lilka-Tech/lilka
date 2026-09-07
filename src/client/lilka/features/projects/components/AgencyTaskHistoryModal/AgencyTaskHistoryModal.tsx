import type { CSSProperties } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { AgencyConversationExecutionPanel } from '@/client/lilka/features/chat/components/AgencyConversationExecutionPanel/AgencyConversationExecutionPanel';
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
  zIndex: 120,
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
  padding: '24px 20px',
  background: 'color-mix(in srgb, var(--lk-bg) 18%, transparent)',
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
  width: 'min(1180px, 96%)',
  height: 'min(90%, 980px)',
  maxHeight: 'calc(100% - 48px)',
  display: 'flex',
  flexDirection: 'column',
  borderRadius: 12,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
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
    onError: (error) => setDeleteError(error.message || 'Não foi possível excluir a task.'),
  });
  const archiveTask = trpc.taskRouter.updateTask.useMutation({
    onSuccess: async () => {
      await utils.taskRouter.queryTasksByAgency.invalidate({ agencyId });
      setArchiveConfirmOpen(false);
      onClose();
    },
    onError: (error) => setArchiveError(error.message || 'Não foi possível arquivar a task.'),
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
    <section
      ref={dialogRef}
      style={inline ? inlineDialogStyle : dialogStyle}
      role="dialog"
      aria-modal={true}
      aria-labelledby={titleId}
    >
      <div style={headerStyle}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            id={titleId}
            style={{ fontSize: 15, fontWeight: 700, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            {taskLabel?.trim() || 'Histórico da task'}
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
          aria-label={archivedView ? 'Desarquivar task' : 'Arquivar task'}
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
          aria-label="Excluir task"
          disabled={deleteTask.isPending}
          onClick={() => {
            setDeleteError(null);
            setDeleteConfirmOpen(true);
          }}
          style={{ color: 'var(--lk-err)' }}
        >
          <Icon name="Trash" size="sm" />
        </Button>
        <Button ref={closeButtonRef} variant="ghost" size="sm" iconOnly aria-label="Fechar histórico da task" onClick={onClose}>
          <Icon name="X" size="sm" />
        </Button>
      </div>
      <div style={bodyStyle}>
        <AgencyConversationExecutionPanel agencyId={agencyId} agencyName={agencyName} linkedTaskId={taskId} projectId={projectId} hideKanbanLink hideHeader />
      </div>
      <ConfirmDialog
        isOpen={archiveConfirmOpen}
        title="Arquivar esta task?"
        message={`Arquivar "${taskLabel?.trim() || taskId}"${agencyName ? ` de "${agencyName}"` : ''}? A task sairá do board ativo e poderá ser recuperada em Arquivadas.`}
        confirmLabel="Arquivar task"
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
        title="Excluir esta task?"
        message={`Excluir "${taskLabel?.trim() || taskId}"${agencyName ? ` de "${agencyName}"` : ''}? O histórico será removido permanentemente e o processamento em andamento será interrompido. Worktrees gerenciados limpos podem ser removidos; alterações locais serão preservadas.`}
        confirmLabel="Excluir task"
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

  return <div style={overlayStyle}>{panel}</div>;
}
