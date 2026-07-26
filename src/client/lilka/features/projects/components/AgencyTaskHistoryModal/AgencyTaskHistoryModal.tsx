import type { CSSProperties } from 'react';
import { useEffect, useId, useRef } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgencyConversationExecutionPanel } from '@/client/lilka/features/chat/components/AgencyConversationExecutionPanel/AgencyConversationExecutionPanel';

export interface AgencyTaskHistoryModalProps {
  isOpen: boolean;
  agencyId: string;
  agencyName?: string | null;
  taskId: string;
  taskLabel?: string | null;
  projectId?: string | null;
  onClose: () => void;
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

const dialogStyle: CSSProperties = {
  width: 'min(920px, 100%)',
  height: 'min(86vh, 920px)',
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
  padding: '12px 14px',
  borderBottom: '1px solid var(--lk-border)',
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
}: AgencyTaskHistoryModalProps) {
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const titleId = useId();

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
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div style={overlayStyle} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section ref={dialogRef} style={dialogStyle} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div style={headerStyle}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div id={titleId} style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {taskLabel?.trim() || 'Histórico da task'}
            </div>
            {agencyName && (
              <div style={{ marginTop: 2, fontSize: 11, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {agencyName}
              </div>
            )}
          </div>
          <Button ref={closeButtonRef} variant="ghost" size="sm" iconOnly aria-label="Fechar histórico da task" onClick={onClose}>
            <Icon name="X" size="sm" />
          </Button>
        </div>
        <div style={bodyStyle}>
          <AgencyConversationExecutionPanel
            agencyId={agencyId}
            agencyName={agencyName}
            linkedTaskId={taskId}
            projectId={projectId}
            hideKanbanLink
          />
        </div>
      </section>
    </div>
  );
}
