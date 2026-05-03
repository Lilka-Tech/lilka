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

export function SidebarViewToggle({ view, onChange, counts }: SidebarViewToggleProps) {
  return (
    <div
      role="tablist"
      aria-label="Alternar visualização da sidebar"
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
      {TABS.map((tab) => {
        const active = view === tab.id;
        const count = counts?.[tab.id];
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            style={{
              width: '100%',
              minHeight: 32,
              padding: '0 8px',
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
              transition: 'background .12s, color .12s',
              boxShadow: active ? 'var(--lk-sh-1)' : 'none',
            }}
          >
            <Icon name={tab.icon} size="sm" />
            <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left' }}>{tab.label}</span>
            {typeof count === 'number' && (
              <span
                title={`${count} itens`}
                style={{
                  minWidth: 22,
                  height: 18,
                  padding: '0 6px',
                  borderRadius: 999,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 10.5,
                  color: active ? 'var(--lk-accent)' : 'var(--lk-fg-4)',
                  background: active ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
                  flexShrink: 0,
                }}
              >
                {count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
