import { useModalFocus } from '@/client/lilka/hooks/useModalFocus';
import { type CSSProperties, useId } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { ProjectFormValues } from '@/client/lilka/components/molecules/ProjectForm';
import { ProjectForm } from '@/client/lilka/components/molecules/ProjectForm';
import { t as uiText } from '@/client/lilka/i18n';

export interface NewProjectDialogProps {
  onClose: () => void | Promise<unknown>;
  onSubmit: (values: ProjectFormValues) => void | Promise<unknown>;
}

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.002 240 / 0.45)',
  display: 'grid',
  placeItems: 'center',
  padding: 16,
  overflow: 'auto',
  // Matches --lk-z-modal in globals.css (semantic z-index scale).
  zIndex: 1200,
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
  width: 'min(560px, calc(100vw - 32px))',
  maxHeight: 'calc(100dvh - 32px)',
  minHeight: 0,
  background: 'var(--lk-panel-solid)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  boxShadow: 'var(--lk-sh-pop)',
  display: 'flex',
  flexDirection: 'column',
  position: 'relative',
  zIndex: 1,
  overflow: 'hidden',
};

const modalHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '14px 16px',
  borderBottom: '1px solid var(--lk-border)',
};

const modalTitleStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  fontWeight: 700,
  fontSize: 14,
  color: 'var(--lk-fg)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const modalBodyStyle: CSSProperties = {
  flex: '1 1 auto',
  minHeight: 0,
  overflowY: 'auto',
  padding: '18px 20px 20px',
};

/**
 * NewProjectDialog — floating modal wrapping `ProjectForm`. Mirrors the
 * backdrop/focus-trap/Escape structure of `NewAgencyDialog` so all "create
 * entity" dialogs in the app share the same interaction model.
 */
export function NewProjectDialog({ onClose, onSubmit }: NewProjectDialogProps) {
  const titleId = useId();
  const dialogRef = useModalFocus(true, onClose);

  return (
    <div style={backdropStyle}>
      <button
        type="button"
        aria-label={uiText('projects.close.new.project.dialog.0c7e32')}
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
        style={backdropButtonStyle}
      />
      <div
        ref={dialogRef}
        style={modalStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div style={modalHeaderStyle}>
          <Icon name="FolderOpen" size="sm" aria-hidden="true" />
          <div id={titleId} style={modalTitleStyle}>
            {uiText('chat.new.project.77aee6')}
          </div>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={uiText('projects.close.new.project.dialog.0c7e32')}
            onClick={onClose}
            type="button"
            style={{ minHeight: 32 }}
          >
            <Icon name="X" size="sm" aria-hidden="true" />
          </Button>
        </div>

        <div style={modalBodyStyle}>
          <ProjectForm onSubmit={onSubmit} onCancel={onClose} />
        </div>
      </div>
    </div>
  );
}
