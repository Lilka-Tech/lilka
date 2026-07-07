import { type CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';

export type ChatMode = 'meta' | 'agent' | 'agency';

export interface ChatModeSelectorProps {
  mode: ChatMode;
  onModeChange: (mode: ChatMode) => void;
  /** Agent/agency items to show in the second dropdown */
  entities: Array<{ id: string; name: string; emoji?: string | null }>;
  selectedEntityId: string | null;
  onEntityChange: (id: string) => void;
}

const triggerStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 3,
  height: 28,
  padding: '0 8px',
  borderRadius: 6,
  border: 'none',
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  fontSize: 11.5,
  fontWeight: 500,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  transition: 'color 0.1s, background 0.1s',
};

const selectStyle: CSSProperties = {
  appearance: 'none',
  border: 'none',
  background: 'transparent',
  color: 'inherit',
  fontSize: 'inherit',
  fontWeight: 'inherit',
  fontFamily: 'inherit',
  cursor: 'pointer',
  padding: '0 14px 0 6px',
  height: 28,
  borderRadius: 6,
  outline: 'none',
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E")`,
  backgroundRepeat: 'no-repeat',
  backgroundPosition: 'right 4px center',
  backgroundSize: '10px',
};

const wrapperStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  flexShrink: 0,
};

const MODE_LABELS: Record<ChatMode, string> = {
  meta: 'Meta',
  agent: 'Agente',
  agency: 'Agência',
};

export function ChatModeSelector({ mode, onModeChange, entities, selectedEntityId, onEntityChange }: ChatModeSelectorProps) {
  return (
    <div style={wrapperStyle}>
      <select
        value={mode}
        onChange={(e) => onModeChange(e.target.value as ChatMode)}
        style={{ ...selectStyle, color: 'var(--lk-fg-3)' }}
        aria-label="Tipo de conversa"
        title="Tipo de conversa"
      >
        <option value="meta">Meta</option>
        <option value="agent">Agente</option>
        <option value="agency">Agência</option>
      </select>
      {mode !== 'meta' && entities.length > 0 && (
        <select
          value={selectedEntityId ?? ''}
          onChange={(e) => onEntityChange(e.target.value)}
          style={{ ...selectStyle, color: 'var(--lk-fg-2)', maxWidth: 140 }}
          aria-label={mode === 'agent' ? 'Selecionar agente' : 'Selecionar agência'}
          title={mode === 'agent' ? 'Selecionar agente' : 'Selecionar agência'}
        >
          <option value="" disabled>
            {mode === 'agent' ? 'Agente...' : 'Agência...'}
          </option>
          {entities.map((entity) => (
            <option key={entity.id} value={entity.id}>
              {entity.emoji ? `${entity.emoji} ` : ''}{entity.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
