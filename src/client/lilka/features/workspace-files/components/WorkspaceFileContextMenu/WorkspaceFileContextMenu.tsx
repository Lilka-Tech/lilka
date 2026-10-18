import { type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';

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
  zIndex: 200,
  minWidth: 220,
  maxWidth: 'calc(100vw - 16px)',
  padding: 6,
  borderRadius: 8,
  border: '1px solid var(--lk-border-strong)',
  background: 'var(--lk-panel-solid)',
  boxShadow: 'var(--lk-sh-3)',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
};

const itemStyle: CSSProperties = {
  width: '100%',
  minHeight: 44,
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 10px',
  border: 0,
  borderRadius: 6,
  background: 'transparent',
  cursor: 'pointer',
  fontFamily: 'inherit',
  fontSize: 12.5,
  textAlign: 'left',
  minWidth: 0,
  outlineOffset: -2,
};

const emptyStyle: CSSProperties = {
  minHeight: 44,
  display: 'flex',
  alignItems: 'center',
  padding: '8px 10px',
  color: 'var(--lk-fg-3)',
  fontSize: 12.5,
  lineHeight: 1.35,
};

const separatorStyle: CSSProperties = {
  height: 1,
  margin: '5px 2px',
  border: 0,
  background: 'var(--lk-divider)',
};

export function WorkspaceFileContextMenu({ x, y, label, actions, onClose }: WorkspaceFileContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [viewportSize, setViewportSize] = useState(() => ({
    width: typeof window === 'undefined' ? 0 : window.innerWidth,
    height: typeof window === 'undefined' ? 0 : window.innerHeight,
  }));

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    const updateViewportSize = () => {
      setViewportSize({ width: window.innerWidth, height: window.innerHeight });
    };
    updateViewportSize();
    window.addEventListener('resize', updateViewportSize);
    window.addEventListener('scroll', updateViewportSize, true);
    return () => {
      window.removeEventListener('resize', updateViewportSize);
      window.removeEventListener('scroll', updateViewportSize, true);
    };
  }, []);

  useLayoutEffect(() => {
    const firstEnabledItem = menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    firstEnabledItem?.focus();
  }, []);

  const position = useMemo(() => {
    if (typeof window === 'undefined') return { left: x, top: y };
    const edgePadding = 8;
    const estimatedWidth = 250;
    const separatorCount = actions.filter((action) => action.separatorBefore).length;
    const estimatedHeight = Math.min(viewportSize.height - edgePadding * 2, actions.length * 44 + separatorCount * 11 + 12);
    return {
      left: Math.min(Math.max(edgePadding, x), Math.max(edgePadding, viewportSize.width - estimatedWidth - edgePadding)),
      top: Math.min(Math.max(edgePadding, y), Math.max(edgePadding, viewportSize.height - estimatedHeight - edgePadding)),
      maxHeight: Math.max(44, viewportSize.height - edgePadding * 2),
    };
  }, [actions, viewportSize.height, viewportSize.width, x, y]);

  const focusMenuItem = useCallback((direction: 'first' | 'last' | 'next' | 'previous') => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
    if (items.length === 0) return;

    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    if (direction === 'first') {
      items[0]?.focus();
      return;
    }
    if (direction === 'last') {
      items.at(-1)?.focus();
      return;
    }

    const fallbackIndex = direction === 'next' ? 0 : items.length - 1;
    const nextIndex = currentIndex === -1 ? fallbackIndex : (currentIndex + (direction === 'next' ? 1 : -1) + items.length) % items.length;
    items[nextIndex]?.focus();
  }, []);

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusMenuItem('next');
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusMenuItem('previous');
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      focusMenuItem('first');
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      focusMenuItem('last');
    }
  };

  const menuLabel = label.trim() ? uiText('workspace-files.file.actions.639eb7', { value0: label }) : uiText('workspace-files.file.actions.23dbbe');

  return createPortal(
    <>
      <button
        type="button"
        aria-label={uiText('workspace-files.close.030ba4', { value0: menuLabel.toLowerCase() })}
        onClick={onClose}
        style={{ position: 'fixed', inset: 0, zIndex: 199, border: 0, background: 'transparent', padding: 0, cursor: 'default' }}
      />
      <div
        ref={menuRef}
        role="menu"
        aria-label={menuLabel}
        style={{ ...menuStyle, ...position }}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={handleMenuKeyDown}
      >
        {actions.length === 0 ? (
          <div role="status" style={emptyStyle}>
            {uiText('workspace-files.no.actions.available.for.this.file.69cfcf')}
          </div>
        ) : (
          actions.map((action) => (
            <div key={action.id} role="none">
              {action.separatorBefore && <hr style={separatorStyle} />}
              <button
                type="button"
                role="menuitem"
                disabled={action.disabled}
                aria-disabled={action.disabled ? true : undefined}
                title={action.label}
                onMouseDown={(event) => {
                  if (event.button !== 0 || action.disabled) return;
                  event.preventDefault();
                  action.onSelect();
                  window.setTimeout(onClose, 0);
                }}
                onClick={(event) => {
                  // Pointer selection already ran on mouse down. Keyboard activation
                  // has detail 0, so it still follows the same action path.
                  if (event.detail !== 0 || action.disabled) return;
                  action.onSelect();
                  window.setTimeout(onClose, 0);
                }}
                style={{
                  ...itemStyle,
                  color: action.disabled ? 'var(--lk-fg-4)' : action.danger ? 'var(--lk-err)' : 'var(--lk-fg)',
                  cursor: action.disabled ? 'default' : 'pointer',
                }}
              >
                {action.icon && <Icon name={action.icon} size="sm" style={{ color: action.disabled ? 'var(--lk-fg-4)' : 'currentColor', flexShrink: 0 }} />}
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{action.label}</span>
              </button>
            </div>
          ))
        )}
      </div>
    </>,
    document.body,
  );
}
