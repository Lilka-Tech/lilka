import type { KeyboardEvent } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';

export type SidebarView = 'conversations' | 'projects' | 'agencies' | 'agents';

export interface SidebarViewToggleProps {
  view: SidebarView;
  onChange: (view: SidebarView) => void;
  counts?: Partial<Record<SidebarView, number>>;
}

const TABS: { id: SidebarView; label: string; icon: IconName }[] = [
  { id: 'conversations', label: 'Conversas', icon: 'Chat' },
  { id: 'projects', label: 'Projetos', icon: 'Folder' },
  { id: 'agents', label: 'Agentes', icon: 'Agents' },
  { id: 'agencies', label: 'Agências', icon: 'Agency' },
];

const COUNT_FORMATTER = new Intl.NumberFormat('pt-BR');
const COMPACT_COUNT_FORMATTER = new Intl.NumberFormat('pt-BR', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

function normalizeCount(count: number | undefined): number | null {
  if (typeof count !== 'number' || !Number.isFinite(count)) return null;
  return Math.max(0, Math.floor(count));
}

function formatCount(count: number): string {
  if (count < 1000) return COUNT_FORMATTER.format(count);
  return COMPACT_COUNT_FORMATTER.format(count);
}

export function SidebarViewToggle({ view, onChange, counts }: SidebarViewToggleProps) {
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const lastIndex = TABS.length - 1;
    let nextIndex: number | null = null;

    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        nextIndex = index === lastIndex ? 0 : index + 1;
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
        nextIndex = index === 0 ? lastIndex : index - 1;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = lastIndex;
        break;
    }

    if (nextIndex === null) return;

    event.preventDefault();
    onChange(TABS[nextIndex].id);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label="Alternar visualização da sidebar"
      aria-orientation="vertical"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 1,
        padding: '4px',
        borderRadius: 8,
        background: 'color-mix(in srgb, var(--lk-panel) 84%, var(--lk-bg-2))',
        border: '1px solid var(--lk-border)',
      }}
    >
      {TABS.map((tab, index) => {
        const active = view === tab.id;
        const count = normalizeCount(counts?.[tab.id]);
        const countLabel = count === null ? null : COUNT_FORMATTER.format(count);
        const compactCountLabel = count === null ? null : formatCount(count);
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={countLabel === null ? tab.label : `${tab.label}, ${countLabel} itens`}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            style={{
              width: '100%',
              minHeight: 44,
              padding: '0 10px',
              background: active ? 'var(--lk-bg)' : 'transparent',
              border: 0,
              borderRadius: 6,
              color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
              fontSize: 12.5,
              fontWeight: active ? 600 : 500,
              fontFamily: 'var(--lk-ff)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              minWidth: 0,
              transition: 'background .12s, color .12s',
              boxShadow: active ? 'var(--lk-sh-1)' : 'none',
            }}
          >
            <Icon aria-hidden="true" name={tab.icon} size="sm" />
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left' }}>{tab.label}</span>
            {count !== null && compactCountLabel !== null && (
              <span
                aria-hidden="true"
                title={`${countLabel} itens`}
                style={{
                  minWidth: 24,
                  maxWidth: 48,
                  minHeight: 20,
                  padding: '0 6px',
                  borderRadius: 999,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 10.5,
                  fontVariantNumeric: 'tabular-nums',
                  color: active ? 'var(--lk-accent)' : 'var(--lk-fg-4)',
                  background: active ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
                  flexShrink: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {compactCountLabel}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
