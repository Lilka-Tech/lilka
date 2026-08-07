import type { CSSProperties } from 'react';
import { useState } from 'react';

interface KnowledgeLabCreateDialogProps {
  onClose: () => void;
  onCreate: (name: string, description: string) => void;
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

export function KnowledgeLabCreateDialog({ onClose, onCreate }: KnowledgeLabCreateDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  return (
    <div
      style={overlayStyle}
      onClick={onClose}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label="Create Knowledge Lab"
    >
      <div style={dialogStyle} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} role="document">
        <h2 style={titleStyle}>Create Knowledge Lab</h2>

        <div>
          <div style={labelStyle}>Name</div>
          <input type="text" style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g., Project Architecture Research" />
        </div>

        <div>
          <div style={labelStyle}>Description</div>
          <textarea
            style={{ ...inputStyle, minHeight: 80, resize: 'vertical' }}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What is this Knowledge Lab for?"
          />
        </div>

        <div style={btnRowStyle}>
          <button type="button" style={btnStyle(false)} onClick={onClose}>
            Cancel
          </button>
          <button type="button" style={btnStyle(true)} onClick={() => name.trim() && onCreate(name.trim(), description.trim())} disabled={!name.trim()}>
            Create
          </button>
        </div>
      </div>
    </div>
  );
}
