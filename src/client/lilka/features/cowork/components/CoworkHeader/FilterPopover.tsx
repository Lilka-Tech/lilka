import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';

export type CoworkFilterType = 'any' | 'doc' | 'sheet' | 'pdf' | 'img' | 'archive' | 'folder';
export type CoworkFilterDate = 'any' | 'today' | 'week' | 'month';
export type CoworkFilterSize = 'any' | 'lt1mb' | 'lt10mb' | 'gt10mb';

export interface CoworkFilterState {
  type: CoworkFilterType;
  date: CoworkFilterDate;
  size: CoworkFilterSize;
}

export const DEFAULT_FILTER: CoworkFilterState = { type: 'any', date: 'any', size: 'any' };

export function isFilterActive(f: CoworkFilterState): boolean {
  return f.type !== 'any' || f.date !== 'any' || f.size !== 'any';
}

export interface FilterPopoverProps {
  value: CoworkFilterState;
  onChange: (next: CoworkFilterState) => void;
}

const popoverStyle: CSSProperties = {
  position: 'absolute',
  top: 'calc(100% + 4px)',
  right: 0,
  zIndex: 40,
  width: 260,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  padding: 12,
  boxShadow: 'var(--lk-sh-3, 0 6px 24px rgba(0,0,0,.18))',
};

const groupLabelStyle: CSSProperties = {
  fontSize: 10,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  color: 'var(--lk-fg-4)',
  fontWeight: 600,
  marginBottom: 6,
};

const rowStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 4,
  marginBottom: 10,
};

const TYPE_OPTIONS: Array<{ value: CoworkFilterType; label: string }> = [
  { value: 'any', label: 'Todos' },
  { value: 'folder', label: 'Pastas' },
  { value: 'doc', label: 'Docs' },
  { value: 'sheet', label: 'Planilhas' },
  { value: 'pdf', label: 'PDF' },
  { value: 'img', label: 'Imagens' },
  { value: 'archive', label: 'Arquivos' },
];

const DATE_OPTIONS: Array<{ value: CoworkFilterDate; label: string }> = [
  { value: 'any', label: 'Qualquer' },
  { value: 'today', label: 'Hoje' },
  { value: 'week', label: '7 dias' },
  { value: 'month', label: '30 dias' },
];

const SIZE_OPTIONS: Array<{ value: CoworkFilterSize; label: string }> = [
  { value: 'any', label: 'Qualquer' },
  { value: 'lt1mb', label: '< 1MB' },
  { value: 'lt10mb', label: '< 10MB' },
  { value: 'gt10mb', label: '> 10MB' },
];

/**
 * FilterPopover — anchored to the `Filtrar` toolbar button; lets the user
 * constrain the grid by file type, mtime range and size bucket. State lives
 * in the page (so it survives popover close). Apply is instant — there is no
 * separate "Apply" button, consistent with Finder's column filters.
 */
export function FilterPopover({ value, onChange }: FilterPopoverProps) {
  return (
    <div style={popoverStyle} role="dialog" aria-label="Filtros">
      <div style={groupLabelStyle}>Tipo</div>
      <div style={rowStyle}>
        {TYPE_OPTIONS.map((o) => (
          <Chip key={o.value} label={o.label} active={value.type === o.value} onClick={() => onChange({ ...value, type: o.value })} />
        ))}
      </div>

      <div style={groupLabelStyle}>Data</div>
      <div style={rowStyle}>
        {DATE_OPTIONS.map((o) => (
          <Chip key={o.value} label={o.label} active={value.date === o.value} onClick={() => onChange({ ...value, date: o.value })} />
        ))}
      </div>

      <div style={groupLabelStyle}>Tamanho</div>
      <div style={rowStyle}>
        {SIZE_OPTIONS.map((o) => (
          <Chip key={o.value} label={o.label} active={value.size === o.value} onClick={() => onChange({ ...value, size: o.value })} />
        ))}
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button size="sm" variant="ghost" onClick={() => onChange(DEFAULT_FILTER)} disabled={!isFilterActive(value)}>
          Limpar
        </Button>
      </div>
    </div>
  );
}

interface ChipProps {
  label: string;
  active: boolean;
  onClick: () => void;
}

function Chip({ label, active, onClick }: ChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        fontSize: 11,
        padding: '3px 8px',
        borderRadius: 999,
        border: `1px solid ${active ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
        background: active ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
        color: active ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
        cursor: 'pointer',
        fontFamily: 'inherit',
        fontWeight: active ? 600 : 400,
      }}
    >
      {label}
    </button>
  );
}

/**
 * FilterToggleButton — renders the `Filtrar` button plus its anchored
 * popover. Closes on outside click. Extracted here so the header itself
 * stays flat.
 */
export function FilterToggleButton({ value, onChange }: FilterPopoverProps) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const active = isFilterActive(value);
  const activeCount = (value.type !== 'any' ? 1 : 0) + (value.date !== 'any' ? 1 : 0) + (value.size !== 'any' ? 1 : 0);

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

  return (
    <div ref={wrapperRef} style={{ position: 'relative' }}>
      <Button
        variant={active ? 'accent' : 'default'}
        size="sm"
        leftIcon={<Icon name="Filter" size="sm" />}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        Filtrar{activeCount > 0 ? ` · ${activeCount}` : ''}
      </Button>
      {open && <FilterPopover value={value} onChange={onChange} />}
    </div>
  );
}
