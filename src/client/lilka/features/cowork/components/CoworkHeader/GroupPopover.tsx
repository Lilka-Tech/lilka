import { type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';

export type CoworkGroupMode = 'date' | 'kind' | 'none';

export const DEFAULT_GROUP_MODE: CoworkGroupMode = 'date';

export interface GroupToggleButtonProps {
  value: CoworkGroupMode;
  onChange: (next: CoworkGroupMode) => void;
  compact?: boolean;
}

const popoverStyle: CSSProperties = {
  position: 'fixed',
  zIndex: 40,
  width: 190,
  maxWidth: 'calc(100vw - 16px)',
  maxHeight: 'calc(100vh - 16px)',
  overflowY: 'auto',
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
  minWidth: 0,
};

const GROUP_OPTIONS: Array<{ value: CoworkGroupMode; label: string }> = [
  { value: 'date', label: 'Data' },
  { value: 'kind', label: 'Tipo' },
  { value: 'none', label: 'Sem agrupamento' },
];

export function GroupToggleButton({ value, onChange, compact = false }: GroupToggleButtonProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(
      0,
      GROUP_OPTIONS.findIndex((option) => option.value === value),
    ),
  );
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [floatingStyle, setFloatingStyle] = useState<CSSProperties | null>(null);

  const closeMenu = useCallback((restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  const updateFloatingStyle = useCallback(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    const rect = wrapper.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const edgePadding = 8;
    const gap = 4;
    const width = Math.min(190, viewportWidth - edgePadding * 2);
    const estimatedHeight = Math.min(132, viewportHeight - edgePadding * 2);
    const left = Math.min(Math.max(edgePadding, rect.right - width), Math.max(edgePadding, viewportWidth - width - edgePadding));
    const spaceBelow = viewportHeight - rect.bottom - edgePadding;
    const spaceAbove = rect.top - edgePadding;
    const placeAbove = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    const top = placeAbove
      ? Math.max(edgePadding, rect.top - gap - estimatedHeight)
      : Math.min(rect.bottom + gap, Math.max(edgePadding, viewportHeight - estimatedHeight - edgePadding));

    setFloatingStyle({ top, left, width });
  }, []);

  useEffect(() => {
    if (!open) return;
    const selectedIndex = GROUP_OPTIONS.findIndex((option) => option.value === value);
    setActiveIndex(Math.max(0, selectedIndex));
  }, [open, value]);

  useEffect(() => {
    if (!open || !floatingStyle) return;
    itemRefs.current[activeIndex]?.focus();
  }, [activeIndex, floatingStyle, open]);

  useLayoutEffect(() => {
    if (!open) {
      setFloatingStyle(null);
      return;
    }

    updateFloatingStyle();
    window.addEventListener('resize', updateFloatingStyle);
    window.addEventListener('scroll', updateFloatingStyle, true);
    return () => {
      window.removeEventListener('resize', updateFloatingStyle);
      window.removeEventListener('scroll', updateFloatingStyle, true);
    };
  }, [open, updateFloatingStyle]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      closeMenu();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [closeMenu, open]);

  const selectOption = useCallback(
    (next: CoworkGroupMode) => {
      onChange(next);
      closeMenu();
    },
    [closeMenu, onChange],
  );

  const handleMenuKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
        return;
      }

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        setActiveIndex((current) => (current + direction + GROUP_OPTIONS.length) % GROUP_OPTIONS.length);
        return;
      }

      if (event.key === 'Home') {
        event.preventDefault();
        setActiveIndex(0);
        return;
      }

      if (event.key === 'End') {
        event.preventDefault();
        setActiveIndex(GROUP_OPTIONS.length - 1);
        return;
      }

      if (event.key === 'Tab') {
        closeMenu(false);
      }
    },
    [closeMenu],
  );

  const label = GROUP_OPTIONS.find((option) => option.value === value)?.label ?? 'Data';

  return (
    <div ref={wrapperRef} style={{ position: 'relative' }}>
      <Button
        ref={triggerRef}
        variant="default"
        size="sm"
        iconOnly={compact}
        leftIcon={<Icon name="Layers" size="sm" />}
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={open ? 'cowork-group-menu' : undefined}
        aria-label={`Agrupar arquivos: ${label}`}
        title={`Agrupar: ${label}`}
      >
        {!compact && <>Agrupar: {label}</>}
      </Button>
      {open &&
        createPortal(
          <>
            <button
              type="button"
              aria-label="Fechar menu de agrupamento"
              onClick={() => closeMenu()}
              style={{ position: 'fixed', inset: 0, zIndex: 39, border: 0, background: 'transparent', padding: 0, cursor: 'default' }}
            />
            <div
              id="cowork-group-menu"
              style={{ ...popoverStyle, ...floatingStyle, visibility: floatingStyle ? 'visible' : 'hidden' }}
              role="menu"
              aria-label="Agrupar arquivos"
              onKeyDown={handleMenuKeyDown}
            >
              {GROUP_OPTIONS.map((option, index) => {
                const active = option.value === value;
                const focused = index === activeIndex;
                return (
                  <button
                    key={option.value}
                    ref={(element) => {
                      itemRefs.current[index] = element;
                    }}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    tabIndex={focused ? 0 : -1}
                    style={{
                      ...itemStyle,
                      background: active || focused ? 'var(--lk-accent-soft)' : 'transparent',
                      color: active ? 'var(--lk-accent)' : 'var(--lk-fg-2)',
                      fontWeight: active ? 600 : 400,
                    }}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => selectOption(option.value)}
                  >
                    <Icon name={active ? 'Check' : 'Layers'} size="sm" style={{ color: active ? 'var(--lk-accent)' : 'var(--lk-fg-4)' }} />
                    <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{option.label}</span>
                  </button>
                );
              })}
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}
