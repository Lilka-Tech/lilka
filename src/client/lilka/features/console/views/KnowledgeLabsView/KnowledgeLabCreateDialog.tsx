import type { CSSProperties } from 'react';
import { useRef, useState } from 'react';
import { useModalFocus } from '@/client/lilka/hooks/useModalFocus';
import { t as uiText } from '@/client/lilka/i18n';

interface KnowledgeLabCreateDialogProps {
  onClose: () => void;
  onCreate: (name: string, description: string) => void | Promise<void>;
  isPending: boolean;
  error: string | null;
}

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(0, 0, 0, 0.5)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 1000,
};

const dialogStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 12,
  padding: 24,
  width: 420,
  maxWidth: '90vw',
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  boxShadow: 'var(--lk-sh-2, 0 8px 32px rgba(0,0,0,0.2))',
};

const titleStyle: CSSProperties = {
  fontSize: 16,
  fontWeight: 700,
  color: 'var(--lk-fg)',
  margin: 0,
};

const labelStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.5,
  marginBottom: 4,
};

const inputStyle: CSSProperties = {
  width: '100%',
  padding: '10px 14px',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  fontSize: 13,
  fontFamily: 'var(--lk-ff)',
  outline: 'none',
  boxSizing: 'border-box',
};

const btnRowStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'flex-end',
  gap: 8,
  marginTop: 8,
};

const btnStyle = (primary: boolean): CSSProperties => ({
  padding: '8px 16px',
  borderRadius: 6,
  border: primary ? 'none' : '1px solid var(--lk-border)',
  background: primary ? 'var(--lk-accent)' : 'transparent',
  color: primary ? '#fff' : 'var(--lk-fg-2)',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
});

export function KnowledgeLabCreateDialog({ onClose, onCreate, isPending, error }: KnowledgeLabCreateDialogProps) {
  const modalRef = useModalFocus(true, onClose, isPending);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const submitting = useRef(false);

  return (
    <div
      style={overlayStyle}
      onClick={() => !isPending && onClose()}
      onKeyDown={(e) => e.key === 'Escape' && !isPending && onClose()}
      ref={modalRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Create Knowledge Lab"
    >
      <div style={dialogStyle} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} role="document">
        <h2 style={titleStyle}>Create Knowledge Lab</h2>

        <div>
          <label htmlFor="knowledge-lab-create-name" style={labelStyle}>
            Name
          </label>
          <input
            id="knowledge-lab-create-name"
            aria-required="true"
            aria-describedby="knowledge-lab-create-name-help"
            type="text"
            style={inputStyle}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Project Architecture Research"
          />
          <div id="knowledge-lab-create-name-help" style={{ marginTop: 6, fontSize: 12, color: 'var(--lk-fg-3)' }}>
            {uiText('console.enter.a.unique.name.for.this.project.the.name.c279d3')}
          </div>
        </div>

        <div>
          <label htmlFor="knowledge-lab-create-description" style={labelStyle}>
            Description
          </label>
          <textarea
            id="knowledge-lab-create-description"
            style={{ ...inputStyle, minHeight: 80, resize: 'vertical' }}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What is this Knowledge Lab for?"
          />
        </div>

        <div style={btnRowStyle}>
          {error ? (
            <div
              role="alert"
              style={{
                marginRight: 'auto',
                color: 'var(--lk-fg-danger)',
                fontSize: 12,
              }}
            >
              {error}
            </div>
          ) : null}
          <button type="button" style={btnStyle(false)} onClick={onClose} disabled={isPending}>
            Cancel
          </button>
          <button
            type="button"
            style={btnStyle(true)}
            onClick={async () => {
              if (!name.trim() || isPending || submitting.current) return;
              submitting.current = true;
              try {
                await onCreate(name.trim(), description.trim());
              } catch {
                // The parent mutation keeps the actionable error and the draft visible.
              } finally {
                submitting.current = false;
              }
            }}
            disabled={!name.trim() || isPending}
          >
            {isPending ? 'Creating…' : 'Create'}
          </button>
        </div>
      </div>
    </div>
  );
}
