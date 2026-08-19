import { type CSSProperties, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { CommentsMap } from '../ChangesPanel';

export interface FeedbackDialogProps {
  comments: CommentsMap;
  onSubmit: (message: string) => void;
  onCancel: () => void;
}

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.35)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 50,
};

const dialogStyle: CSSProperties = {
  width: 'min(100%, 520px)',
  maxHeight: '80vh',
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 12,
  boxShadow: 'var(--lk-sh-pop)',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '14px 18px',
  borderBottom: '1px solid var(--lk-border)',
};

const titleStyle: CSSProperties = {
  fontSize: 14,
  fontWeight: 600,
  color: 'var(--lk-fg)',
  flex: 1,
};

const bodyStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: '14px 18px',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const previewStyle: CSSProperties = {
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: '10px 12px',
  fontSize: 11.5,
  fontFamily: 'var(--lk-ff-mono)',
  lineHeight: 1.5,
  color: 'var(--lk-fg-2)',
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
  maxHeight: 200,
  overflowY: 'auto',
};

const labelStyle: CSSProperties = {
  fontSize: 11.5,
  fontWeight: 600,
  color: 'var(--lk-fg-2)',
};

const textareaStyle: CSSProperties = {
  width: '100%',
  minHeight: 64,
  padding: '8px 10px',
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  fontSize: 12,
  fontFamily: 'var(--lk-ff)',
  color: 'var(--lk-fg)',
  resize: 'vertical',
  outline: 'none',
};

const footerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: 8,
  padding: '12px 18px',
  borderTop: '1px solid var(--lk-border)',
};

/**
 * Assembles comments into a structured text message for the agent.
 */
export function assembleCommentsMessage(comments: CommentsMap, complementary: string): string {
  const lines: string[] = [];

  const sorted = [...comments.entries()].sort(([a], [b]) => a.localeCompare(b));

  for (const [key, text] of sorted) {
    lines.push(`[${key}] ${text}`);
  }

  if (complementary.trim()) {
    lines.push('');
    lines.push(complementary.trim());
  }

  return lines.join('\n');
}

export function FeedbackDialog({ comments, onSubmit, onCancel }: FeedbackDialogProps) {
  const [complementary, setComplementary] = useState('');

  const preview = assembleCommentsMessage(comments, complementary);

  const handleSubmit = () => {
    onSubmit(preview);
  };

  return (
    <div style={backdropStyle} onClick={onCancel} onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <div
        style={dialogStyle}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={() => {}}
        role="dialog"
        aria-modal="true"
        aria-labelledby="feedback-dialog-title"
      >
        <div style={headerStyle}>
          <Icon name="Send" size="sm" />
          <span id="feedback-dialog-title" style={titleStyle}>
            Enviar feedback
          </span>
          <Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="X" size="sm" />} onClick={onCancel} aria-label="Fechar" />
        </div>

        <div style={bodyStyle}>
          <div>
            <span style={labelStyle}>Preview da mensagem</span>
            <div style={{ ...previewStyle, marginTop: 6 }}>{preview}</div>
          </div>

          <div>
            <span style={labelStyle}>Mensagem complementar (opcional)</span>
            <textarea
              style={{ ...textareaStyle, marginTop: 6 }}
              value={complementary}
              onChange={(e) => setComplementary(e.target.value)}
              placeholder="Adicione contexto extra para o agente..."
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleSubmit();
              }}
            />
          </div>
        </div>

        <div style={footerStyle}>
          <Button variant="ghost" size="sm" onClick={onCancel}>
            Cancelar
          </Button>
          <Button variant="primary" size="sm" leftIcon={<Icon name="Send" size="sm" />} onClick={handleSubmit}>
            Enviar
          </Button>
        </div>
      </div>
    </div>
  );
}
