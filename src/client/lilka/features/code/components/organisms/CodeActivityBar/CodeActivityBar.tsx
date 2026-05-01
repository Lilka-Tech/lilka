import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';

export type CodeActivityPanel = 'files' | 'search';

interface ActivityItem {
  id: CodeActivityPanel;
  icon: IconName;
  label: string;
}

const ITEMS: readonly ActivityItem[] = [
  { id: 'files', icon: 'Folder', label: 'Files' },
  { id: 'search', icon: 'Search', label: 'Search' },
];

const railStyle: CSSProperties = {
  width: 44,
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderRight: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  padding: '8px 0',
  gap: 4,
};

export interface CodeActivityBarProps {
  activePanel: CodeActivityPanel;
  orientation?: 'vertical' | 'horizontal';
  embedded?: boolean;
  onPanelChange: (panel: CodeActivityPanel) => void;
  onSelectFolder?: () => void;
  onRefresh?: () => void;
}

/**
 * CodeActivityBar — compact Files / Search rail with local workspace actions.
 */
export function CodeActivityBar({ activePanel, orientation = 'vertical', embedded = false, onPanelChange, onSelectFolder, onRefresh }: CodeActivityBarProps) {
  const horizontal = orientation === 'horizontal';
  const buttonSize = embedded ? 30 : 36;
  return (
    <div
      style={{
        ...railStyle,
        width: horizontal ? '100%' : railStyle.width,
        height: horizontal ? (embedded ? 32 : 44) : undefined,
        flexDirection: horizontal ? 'row' : 'column',
        borderRight: horizontal ? 0 : railStyle.borderRight,
        borderBottom: horizontal && !embedded ? '1px solid var(--lk-border)' : 0,
        padding: horizontal ? (embedded ? 0 : '4px 8px') : railStyle.padding,
        gap: embedded ? 4 : railStyle.gap,
        background: embedded ? 'transparent' : railStyle.background,
      }}
      role="tablist"
      aria-label="Code activity bar"
    >
      {ITEMS.map((item) => {
        const active = item.id === activePanel;
        const color = active ? 'var(--lk-fg)' : 'var(--lk-fg-3)';
        return (
          <button
            key={item.id}
            type="button"
            title={item.label}
            aria-label={item.label}
            aria-pressed={active}
            onClick={() => onPanelChange(item.id)}
            style={{
              width: buttonSize,
              height: buttonSize,
              borderRadius: 6,
              border: 0,
              background: active ? 'var(--lk-panel)' : 'transparent',
              color,
              cursor: 'pointer',
              display: 'grid',
              placeItems: 'center',
              position: 'relative',
              boxShadow: active ? 'var(--lk-sh-1)' : 'none',
            }}
          >
            <Icon name={item.icon} size="md" />
          </button>
        );
      })}
      <span style={{ flex: 1 }} />
      {onSelectFolder && (
        <button
          type="button"
          title="Selecionar pasta"
          aria-label="Selecionar pasta"
          onClick={onSelectFolder}
          style={{
            width: buttonSize,
            height: buttonSize,
            borderRadius: 6,
            border: 0,
            background: 'transparent',
            color: 'var(--lk-fg-3)',
            cursor: 'pointer',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <Icon name="FolderOpen" size="md" />
        </button>
      )}
      {onRefresh && (
        <button
          type="button"
          title="Recarregar explorer"
          aria-label="Recarregar explorer"
          onClick={onRefresh}
          style={{
            width: buttonSize,
            height: buttonSize,
            borderRadius: 6,
            border: 0,
            background: 'transparent',
            color: 'var(--lk-fg-3)',
            cursor: 'pointer',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <Icon name="Refresh" size="md" />
        </button>
      )}
    </div>
  );
}
