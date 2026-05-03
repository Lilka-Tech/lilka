import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';

export type AgencyConfigAction = 'config' | 'delete';

export interface AgencyConfigMenuProps {
  onAction: (action: AgencyConfigAction) => void;
}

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

const MENU_ITEMS: { action: AgencyConfigAction; label: string; icon: IconName; danger?: boolean }[] = [
  { action: 'config', label: 'Editar configuração', icon: 'Settings' },
  { action: 'delete', label: 'Excluir', icon: 'Trash', danger: true },
];

export function AgencyConfigMenu({ onAction }: AgencyConfigMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const handle = (action: AgencyConfigAction) => {
    setOpen(false);
    onAction(action);
  };

  return (
    <div ref={wrapperRef} style={{ position: 'relative' }}>
      <Button size="sm" aria-label="Configuração da agência" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Configuração
      </Button>
      {open && (
        <div
          role="menu"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            right: 0,
            background: 'var(--lk-panel)',
            border: '1px solid var(--lk-border-strong)',
            borderRadius: 8,
            boxShadow: 'var(--lk-sh-3)',
            padding: 4,
            minWidth: 180,
            zIndex: 90,
          }}
        >
          {MENU_ITEMS.map((item) => (
            <span key={item.action}>
              {item.danger && <div style={{ height: 1, margin: '4px 2px', background: 'var(--lk-border)' }} />}
              <button type="button" role="menuitem" style={item.danger ? dangerItemStyle : itemStyle} onClick={() => handle(item.action)}>
                <Icon name={item.icon} size="sm" />
                {item.label}
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
