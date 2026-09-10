import type { CSSProperties } from 'react';
import { t as uiText } from '@/client/lilka/i18n';

export type BrokerArchiveType = 'conversations' | 'tasks';

const groupStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 2,
  padding: 3,
  borderRadius: 7,
  background: 'var(--lk-bg-3)',
};

const buttonStyle: CSSProperties = {
  height: 28,
  border: 0,
  borderRadius: 5,
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  fontFamily: 'var(--lk-ff)',
  fontSize: 11.5,
  fontWeight: 600,
  cursor: 'pointer',
};

export function BrokerArchiveTypeSwitch({ value, onChange }: { value: BrokerArchiveType; onChange: (value: BrokerArchiveType) => void }) {
  return (
    <div role="tablist" aria-label={uiText('projects.archived.item.type.186b69')} style={groupStyle}>
      {(
        [
          ['conversations', uiText('components.conversations.86d0e6')],
          ['tasks', 'Tasks'],
        ] as const
      ).map(([id, label]) => {
        const active = value === id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(id)}
            style={{
              ...buttonStyle,
              ...(active ? { background: 'var(--lk-panel)', color: 'var(--lk-fg)', boxShadow: 'var(--lk-sh-1)' } : {}),
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
