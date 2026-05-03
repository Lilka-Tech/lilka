import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';

export type CoworkGroupMode = 'date' | 'kind' | 'none';

export const DEFAULT_GROUP_MODE: CoworkGroupMode = 'date';

export interface GroupToggleButtonProps {
  value: CoworkGroupMode;
  onChange: (next: CoworkGroupMode) => void;
  compact?: boolean;
}

const popoverStyle: CSSProperties = {
  position: 'absolute',
  top: 'calc(100% + 4px)',
  right: 0,
  zIndex: 40,
  width: 180,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  padding: 8,
  boxShadow: 'var(--lk-sh-3, 0 6px 24px rgba(0,0,0,.18))',
};

const itemStyle: CSSProperties = {
  width: '100%',
  border: 0,
  background: 'transparent',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '7px 8px',
  borderRadius: 6,
  color: 'var(--lk-fg-2)',
  cursor: 'pointer',
  fontFamily: 'inherit',
  fontSize: 12,
  textAlign: 'left',
};

const GROUP_OPTIONS: Array<{ value: CoworkGroupMode; label: string }> = [
  { value: 'date', label: 'Data' },
  { value: 'kind', label: 'Tipo' },
  { value: 'none', label: 'Sem agrupamento' },
];

export function GroupToggleButton({ value, onChange, compact = false }: GroupToggleButtonProps) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (!wrapperRef.current) return;
      if (!wrapperRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const label = GROUP_OPTIONS.find((option) => option.value === value)?.label ?? 'Data';

  return (
    <div ref={wrapperRef} style={{ position: 'relative' }}>
      <button
        type="button"
        className={`lk-btn lk-default lk-sm${compact ? ' lk-icon' : ''}`}
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`Agrupar arquivos: ${label}`}
        title={`Agrupar: ${label}`}
      >
        <Icon name="Layers" size="sm" />
        {!compact && <>Agrupar: {label}</>}
      </button>
      {open && (
        <div style={popoverStyle} role="menu" aria-label="Agrupar arquivos">
          {GROUP_OPTIONS.map((option) => {
            const active = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                style={{
                  ...itemStyle,
                  background: active ? 'var(--lk-accent-soft)' : 'transparent',
                  color: active ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
                  fontWeight: active ? 600 : 400,
                }}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
              >
                <Icon name={active ? 'Check' : 'Layers'} size="sm" style={{ color: active ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }} />
                {option.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
