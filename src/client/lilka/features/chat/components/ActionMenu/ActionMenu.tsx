import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';

export type ActionMenuItem<Action extends string> = {
  action: Action;
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  separatorBefore?: boolean;
};

export interface ActionMenuProps<Action extends string> {
  trigger: (open: boolean, toggle: () => void) => ReactNode;
  items: ActionMenuItem<Action>[];
  onAction: (action: Action) => void;
  minWidth?: number;
}

const menuStyle: CSSProperties = {
  position: 'absolute',
  top: 'calc(100% + 6px)',
  right: 0,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 8,
  boxShadow: 'var(--lk-sh-3)',
  padding: 4,
  zIndex: 90,
};

const itemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  width: '100%',
  padding: '6px 10px',
  border: 0,
  background: 'transparent',
  textAlign: 'left',
  fontSize: 12.5,
  color: 'var(--lk-fg)',
  cursor: 'pointer',
  borderRadius: 6,
  fontFamily: 'inherit',
};

const dangerItemStyle: CSSProperties = {
  ...itemStyle,
  color: 'var(--lk-danger, #c53030)',
};

const separatorStyle: CSSProperties = {
  height: 1,
  margin: '4px 2px',
  background: 'var(--lk-border)',
};

export function ActionMenu<Action extends string>({ trigger, items, onAction, minWidth = 180 }: ActionMenuProps<Action>) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const handleAction = (action: Action) => {
    setOpen(false);
    onAction(action);
  };

  return (
    <div ref={wrapperRef} style={{ position: 'relative' }}>
      {trigger(open, () => setOpen((current) => !current))}
      {open && (
        <div role="menu" style={{ ...menuStyle, minWidth }}>
          {items.map((item) => (
            <span key={item.action}>
              {item.separatorBefore && <div style={separatorStyle} />}
              <button type="button" role="menuitem" style={item.danger ? dangerItemStyle : itemStyle} onClick={() => handleAction(item.action)}>
                {item.icon}
                {item.label}
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
