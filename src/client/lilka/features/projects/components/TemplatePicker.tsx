import type { CSSProperties } from 'react';
import { useConversationTemplates } from '../hooks/useConversationTemplates';

const rowStyle: CSSProperties = {
  display: 'flex',
  gap: 8,
  overflowX: 'auto',
  padding: '8px 0',
};

const cardStyle: CSSProperties = {
  padding: '8px 12px',
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  cursor: 'pointer',
  minWidth: 120,
  maxWidth: 200,
};

const nameStyle: CSSProperties = { fontSize: 12.5, fontWeight: 500, color: 'var(--lk-fg)' };
const descStyle: CSSProperties = { fontSize: 11, color: 'var(--lk-fg-3)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

export interface TemplatePickerProps {
  projectId: string;
  onSelect: (template: { agentId?: string | null; starterPrompt: string }) => void;
}

export function TemplatePicker({ projectId, onSelect }: TemplatePickerProps) {
  const { templates, isLoading } = useConversationTemplates(projectId);

  if (isLoading) return null;

  if (templates.length === 0) {
    return (
      <div style={{ padding: '4px 0', fontSize: 11, color: 'var(--lk-fg-3)' }}>
        <span style={{ cursor: 'pointer', textDecoration: 'underline' }}>Criar template</span>
      </div>
    );
  }

  return (
    <div style={rowStyle}>
      {templates.map((t) => (
        <button
          type="button"
          key={t.id}
          style={{ ...cardStyle, font: 'inherit', textAlign: 'left', cursor: 'pointer' }}
          onClick={() => onSelect({ agentId: t.agentId, starterPrompt: t.starterPrompt })}
        >
          <div style={nameStyle}>{t.name}</div>
          {t.description && <div style={descStyle}>{t.description}</div>}
        </button>
      ))}
    </div>
  );
}
