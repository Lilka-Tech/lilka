import { type CSSProperties, useMemo } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';

export type ChatCategory = 'all' | 'archived' | 'by-agent';

const CHAT_CATEGORIES: ContextNavItem[] = [
  { id: 'all', label: 'Todas', icon: 'Chat' },
  { id: 'by-agent', label: 'Por agente', icon: 'Agents' },
];

const archivedButtonStyle: CSSProperties = {
  width: '100%',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 3,
  padding: '10px 6px',
  borderRadius: 8,
  border: 'none',
  background: 'transparent',
  color: 'var(--lk-fg-3)',
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
  fontSize: 10,
  fontWeight: 600,
  lineHeight: 1.2,
};

export interface ChatContextNavProps {
  activeCategory: ChatCategory;
  onCategoryChange: (category: ChatCategory) => void;
  counts?: Partial<Record<ChatCategory, number>>;
}

export function ChatContextNav({ activeCategory, onCategoryChange, counts }: ChatContextNavProps) {
  const categoriesWithCounts = useMemo(
    () =>
      CHAT_CATEGORIES.map((item) => ({
        ...item,
        count: counts?.[item.id as ChatCategory],
      })),
    [counts],
  );

  return (
    <ContextNav
      items={categoriesWithCounts}
      activeId={activeCategory}
      onSelect={(id) => onCategoryChange(id as ChatCategory)}
      ariaLabel="Filtros de conversas"
      footer={
        <button
          type="button"
          aria-current={activeCategory === 'archived' ? 'page' : undefined}
          onClick={() => onCategoryChange('archived')}
          style={{
            ...archivedButtonStyle,
            ...(activeCategory === 'archived'
              ? {
                  background: 'var(--lk-accent-soft)',
                  color: 'var(--lk-accent)',
                  boxShadow: 'inset 0 0 0 1px color-mix(in oklab, var(--lk-accent) 42%, transparent)',
                }
              : {}),
          }}
        >
          <Icon name="Archive" size="sm" aria-hidden="true" />
          Arquivadas{counts?.archived ? ` (${counts.archived})` : ''}
        </button>
      }
    />
  );
}
