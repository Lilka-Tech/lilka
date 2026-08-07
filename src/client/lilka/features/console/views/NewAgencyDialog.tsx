import { type CSSProperties, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { trpc } from '@/client/lilka/service';

export interface NewAgencyDialogProps {
  onClose: () => void;
  onCreated?: (agencyId: string) => void;
  scopeProjectId?: string | null;
}

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.002 240 / 0.45)',
  display: 'grid',
  placeItems: 'center',
  padding: 16,
  overflow: 'auto',
  zIndex: 75,
};

const modalStyle: CSSProperties = {
  width: 'min(480px, calc(100vw - 32px))',
  maxHeight: 'calc(100dvh - 32px)',
  minHeight: 0,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  boxShadow: 'var(--lk-sh-pop)',
  display: 'flex',
  flexDirection: 'column',
  position: 'relative',
  zIndex: 1,
  overflow: 'hidden',
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

const fieldStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  minWidth: 0,
};

const fieldLabelStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  fontWeight: 600,
  overflowWrap: 'anywhere',
};

const dialogInputStyle: CSSProperties = {
  ...inputStyle,
  fontSize: 12,
  overflowWrap: 'anywhere',
};

const dialogTextareaStyle: CSSProperties = {
  ...inputStyle,
  minHeight: 60,
  height: 'auto',
  padding: '8px 10px',
  resize: 'vertical',
  fontSize: 12,
  lineHeight: 1.45,
  overflowWrap: 'anywhere',
};

const dialogButtonStyle: CSSProperties = {
  minHeight: 32,
};

const modalBodyStyle: CSSProperties = {
  flex: '1 1 auto',
  minHeight: 0,
  overflowY: 'auto',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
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
  fontWeight: 600,
  fontSize: 13,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const modalFooterStyle: CSSProperties = {
  padding: 12,
  borderTop: '1px solid var(--lk-border)',
  display: 'flex',
  gap: 8,
  justifyContent: 'flex-end',
  flexWrap: 'wrap',
};

const getFocusableElements = (container: HTMLElement) =>
  Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => !element.hasAttribute('disabled') && element.getAttribute('aria-hidden') !== 'true');

const focusFirstDialogControl = (container: HTMLElement | null, preferred?: HTMLElement | null) => {
  if (!container) return;
  const focusTarget = preferred ?? getFocusableElements(container)[0];
  focusTarget?.focus();
};

const trapDialogFocus = (event: ReactKeyboardEvent<HTMLElement>, container: HTMLElement | null) => {
  if (event.key !== 'Tab' || !container) return;
  const focusableElements = getFocusableElements(container);
  if (focusableElements.length === 0) {
    event.preventDefault();
    return;
  }
  const firstElement = focusableElements[0];
  const lastElement = focusableElements.at(-1);
  if (!lastElement) return;
  if (event.shiftKey && document.activeElement === firstElement) {
    event.preventDefault();
    lastElement.focus();
  } else if (!event.shiftKey && document.activeElement === lastElement) {
    event.preventDefault();
    firstElement.focus();
  }
};

/**
 * NewAgencyDialog — minimal form backing `agencyRouter.createAgency`.
 * `name` + `description` are both required by the DTO (min 1). On success we
 * invalidate the agencies list and surface the new id so the caller can
 * auto-select it.
 */
export function NewAgencyDialog({ onClose, onCreated, scopeProjectId }: NewAgencyDialogProps) {
  const utils = trpc.useUtils();
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('');
  const [description, setDescription] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const dialogRef = useRef<HTMLFormElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const descriptionInputRef = useRef<HTMLTextAreaElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const createAgency = trpc.agencyRouter.createAgency.useMutation({
    onSuccess: (agency) => {
      utils.agencyRouter.queryAgencies.invalidate();
      if (agency?.id) onCreated?.(agency.id);
      onClose();
    },
    onError: (err) => {
      setErrorMessage(err.message ?? 'Erro ao criar agência.');
    },
  });

  useEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => focusFirstDialogControl(dialogRef.current, nameInputRef.current));
    return () => {
      cancelAnimationFrame(frame);
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    };
  }, []);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (createAgency.isPending) return;
    setErrorMessage(null);
    const trimmedName = name.trim();
    const trimmedDescription = description.trim();
    if (!trimmedName) {
      setErrorMessage('Informe um nome para criar a agência.');
      nameInputRef.current?.focus();
      return;
    }
    if (!trimmedDescription) {
      setErrorMessage('Informe uma descrição para explicar quando usar esta agência.');
      descriptionInputRef.current?.focus();
      return;
    }
    createAgency.mutate({
      name: trimmedName,
      emoji: emoji.trim() || undefined,
      description: trimmedDescription,
      ...(scopeProjectId ? { projectId: scopeProjectId } : {}),
    });
  };

  const busy = createAgency.isPending;

  return (
    <div style={backdropStyle}>
      <button
        type="button"
        aria-label="Fechar diálogo de criação de agência"
        aria-hidden="true"
        tabIndex={-1}
        onClick={() => !busy && onClose()}
        disabled={busy}
        style={backdropButtonStyle}
      />
      <form
        ref={dialogRef}
        onSubmit={handleSubmit}
        noValidate
        style={modalStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-agency-dialog-title"
        aria-describedby={errorMessage ? 'new-agency-dialog-description new-agency-dialog-error' : 'new-agency-dialog-description'}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) {
            event.preventDefault();
            onClose();
            return;
          }
          trapDialogFocus(event, dialogRef.current);
        }}
      >
        <div style={modalHeaderStyle}>
          <Icon name="Agency" size="sm" aria-hidden="true" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div id="new-agency-dialog-title" style={modalTitleStyle}>
              Nova agência
            </div>
            <div id="new-agency-dialog-description" style={{ marginTop: 3, fontSize: 12, color: 'var(--lk-fg-3)', lineHeight: 1.45, overflowWrap: 'anywhere' }}>
              Defina o nome, o marcador visual e a finalidade operacional da agência.
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label="Fechar diálogo de criação de agência"
            onClick={onClose}
            disabled={busy}
            type="button"
            style={dialogButtonStyle}
          >
            <Icon name="X" size="sm" aria-hidden="true" />
          </Button>
        </div>

        <div style={modalBodyStyle}>
          <label style={fieldStyle}>
            <span style={fieldLabelStyle}>Nome</span>
            <input
              ref={nameInputRef}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Pesquisa de mercado"
              aria-describedby={errorMessage ? 'new-agency-dialog-error' : 'new-agency-dialog-description'}
              aria-invalid={errorMessage && !name.trim() ? true : undefined}
              disabled={busy}
              required
              style={dialogInputStyle}
            />
          </label>
          <label style={fieldStyle}>
            <span style={fieldLabelStyle}>Emoji</span>
            <input
              value={emoji}
              onChange={(e) => setEmoji(e.target.value)}
              placeholder="Opcional"
              maxLength={16}
              aria-describedby="new-agency-dialog-description"
              disabled={busy}
              style={dialogInputStyle}
            />
          </label>
          <label style={fieldStyle}>
            <span style={fieldLabelStyle}>Descrição</span>
            <textarea
              ref={descriptionInputRef}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex.: coordena pesquisa, análise e revisão técnica."
              aria-describedby={errorMessage ? 'new-agency-dialog-error' : 'new-agency-dialog-description'}
              aria-invalid={errorMessage && !description.trim() ? true : undefined}
              disabled={busy}
              required
              style={dialogTextareaStyle}
            />
          </label>

          {errorMessage && (
            <div
              id="new-agency-dialog-error"
              role="alert"
              style={{
                color: 'var(--lk-err)',
                background: 'var(--lk-err-soft)',
                border: '1px solid color-mix(in oklab, var(--lk-err) 35%, transparent)',
                borderRadius: 8,
                padding: 10,
                fontSize: 12,
                lineHeight: 1.45,
                overflowWrap: 'anywhere',
              }}
            >
              {errorMessage}
            </div>
          )}
        </div>

        <div style={modalFooterStyle}>
          <Button size="sm" onClick={onClose} disabled={busy} type="button" style={dialogButtonStyle}>
            Cancelar
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} disabled={busy} type="submit" style={dialogButtonStyle}>
            {busy ? 'Criando...' : 'Criar agência'}
          </Button>
        </div>
      </form>
    </div>
  );
}
