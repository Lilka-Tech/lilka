import { type CSSProperties, useEffect, useMemo } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';

export interface WorkspaceFileContextMenuAction {
  id: string;
  label: string;
  icon?: IconName;
  disabled?: boolean;
  danger?: boolean;
  separatorBefore?: boolean;
  onSelect: () => void;
}

export interface WorkspaceFileContextMenuProps {
  x: number;
  y: number;
  label: string;
  actions: WorkspaceFileContextMenuAction[];
  onClose: () => void;
}

const menuStyle: CSSProperties = {
  position: 'fixed',
  zIndex: 90,
  minWidth: 210,
  padding: 6,
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  boxShadow: 'var(--lk-sh-3, 0 6px 24px rgba(0,0,0,.18))',
};

const itemStyle: CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '7px 8px',
  border: 0,
  borderRadius: 6,
  background: 'transparent',
  cursor: 'pointer',
  fontFamily: 'inherit',
  fontSize: 12,
  textAlign: 'left',
};

export function WorkspaceFileContextMenu({ x, y, label, actions, onClose }: WorkspaceFileContextMenuProps) {
  useEffect(() => {
    const onDocMouseDown = () => onClose();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const position = useMemo(() => {
    if (typeof window === 'undefined') return { left: x, top: y };
    return {
      left: Math.min(x, Math.max(8, window.innerWidth - 230)),
      top: Math.min(y, Math.max(8, window.innerHeight - actions.length * 36 - 18)),
    };
  }, [actions.length, x, y]);

  return (
    <div
      role="menu"
      aria-label={label}
      style={{ ...menuStyle, ...position }}
      onMouseDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      {actions.map((action) => (
        <button
          key={action.id}
          type="button"
          role="menuitem"
          disabled={action.disabled}
          onClick={() => {
            if (action.disabled) return;
            onClose();
            action.onSelect();
          }}
          style={{
            ...itemStyle,
            marginTop: action.separatorBefore ? 6 : 0,
            borderTop: action.separatorBefore ? '1px solid var(--lk-divider)' : 0,
            paddingTop: action.separatorBefore ? 10 : itemStyle.padding,
            color: action.disabled ? 'var(--lk-fg-4)' : action.danger ? 'var(--lk-err)' : 'var(--lk-fg-2)',
            cursor: action.disabled ? 'default' : 'pointer',
          }}
        >
          {action.icon && <Icon name={action.icon} size="sm" style={{ color: action.disabled ? 'var(--lk-fg-4)' : 'currentColor' }} />}
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{action.label}</span>
        </button>
      ))}
    </div>
  );
}
