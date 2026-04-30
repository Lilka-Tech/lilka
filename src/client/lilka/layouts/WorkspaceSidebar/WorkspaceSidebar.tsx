import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import { APP_MODES, type AppMode, useAppMode } from '@/client/lilka/contexts/AppModeContext';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';

interface WorkspaceNavItem {
  id: AppMode;
  label: string;
  icon: IconName;
}

const ITEMS: readonly WorkspaceNavItem[] = [
  { id: 'console', label: 'Console', icon: 'Console' },
  { id: 'chat', label: 'Chat', icon: 'Chat' },
  { id: 'cowork', label: 'Cowork', icon: 'Cowork' },
  { id: 'code', label: 'Code', icon: 'CodeM' },
];

const SHORTCUT_MODES: readonly AppMode[] = ITEMS.map((item) => item.id);

const sidebarStyle: CSSProperties = {
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderRight: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  minHeight: 0,
  transition: 'width 0.16s ease',
  zIndex: 40,
};

const contentStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  flex: 1,
  minHeight: 0,
  overflow: 'hidden',
};

const itemStyle: CSSProperties = {
  width: '100%',
  height: 34,
  border: 0,
  borderRadius: 8,
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
  fontSize: 12.5,
  fontWeight: 500,
  transition: 'background 0.12s, color 0.12s, box-shadow 0.12s',
};

const modeDropdownStyle: CSSProperties = {
  position: 'relative',
};

const modeButtonStyle: CSSProperties = {
  width: '100%',
  minWidth: 0,
  justifyContent: 'space-between',
  color: 'var(--lk-fg-2)',
};

const modeMenuStyle: CSSProperties = {
  position: 'absolute',
  left: 0,
  right: 0,
  bottom: 'calc(100% + 6px)',
  zIndex: 70,
  display: 'flex',
  flexDirection: 'column',
  gap: 3,
  padding: 4,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
  boxShadow: 'var(--lk-sh-pop)',
};

const modeOptionStyle: CSSProperties = {
  ...itemStyle,
  height: 30,
  padding: '0 8px',
  textAlign: 'left',
};

const footerStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  padding: 8,
  borderTop: '1px solid var(--lk-border)',
};

export interface WorkspaceSidebarProps {
  title: string;
  icon: IconName;
  children: ReactNode;
  width?: number;
  ariaLabel?: string;
}

const isAppMode = (value: string | undefined): value is AppMode => Boolean(value && (APP_MODES as readonly string[]).includes(value));

export function WorkspaceSidebar({ title: _title, icon: _icon, children, width: expandedWidth = 224, ariaLabel = 'Menu principal' }: WorkspaceSidebarProps) {
  const { mode, setMode } = useAppMode();
  const { sidebarCollapsed, toggleSidebarCollapsed } = useWorkspaceChrome();
  const navigate = useNavigate();
  const location = useLocation();
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);

  const routeMode = location.pathname.split('/').filter(Boolean)[0];
  const shouldRender = isAppMode(routeMode);
  const width = sidebarCollapsed ? 56 : expandedWidth;
  const activeItem = ITEMS.find((item) => item.id === mode) ?? ITEMS[0];

  const goTo = useCallback(
    (next: AppMode) => {
      setMode(next);
      navigate(`/${next}`);
      setModeMenuOpen(false);
    },
    [navigate, setMode],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const total = ITEMS.length;
      const nextIndex = (currentIndex + delta + total) % total;
      const nextMode = ITEMS[nextIndex]?.id;
      if (!nextMode) return;
      goTo(nextMode);
      buttonRefs.current[nextIndex]?.focus();
    },
    [goTo],
  );

  useEffect(() => {
    const handler = (event: globalThis.KeyboardEvent): void => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const match = /^Digit([1-4])$/.exec(event.code);
      if (!match) return;
      const index = Number(match[1]) - 1;
      const nextMode = SHORTCUT_MODES[index];
      if (!nextMode) return;
      event.preventDefault();
      goTo(nextMode);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [goTo]);

  useEffect(() => {
    if (!modeMenuOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && dropdownRef.current?.contains(target)) return;
      setModeMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsideClick);
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick);
  }, [modeMenuOpen]);

  if (!shouldRender) return null;

  return (
    <aside
      className="lk-workspace-sidebar"
      style={{
        ...sidebarStyle,
        width,
      }}
      aria-label={ariaLabel}
    >
      {!sidebarCollapsed && <div style={contentStyle}>{children}</div>}

      <div style={{ ...footerStyle, marginTop: sidebarCollapsed ? 'auto' : undefined }}>
        <div ref={dropdownRef} style={modeDropdownStyle}>
          <Tooltip label={`Modo atual: ${activeItem.label}`}>
            <Button
              variant="ghost"
              size="sm"
              iconOnly={sidebarCollapsed}
              aria-label="Modos do aplicativo"
              aria-haspopup="menu"
              aria-expanded={modeMenuOpen}
              title="Modos do aplicativo"
              onClick={() => setModeMenuOpen((open) => !open)}
              style={modeButtonStyle}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                <Icon name={activeItem.icon} size="sm" />
                {!sidebarCollapsed && <span>{activeItem.label}</span>}
              </span>
              {!sidebarCollapsed && (
                <Icon name="Chev" size="sm" style={{ transform: modeMenuOpen ? 'rotate(180deg)' : undefined, transition: 'transform 0.12s' }} />
              )}
            </Button>
          </Tooltip>

          {modeMenuOpen && (
            <div role="menu" aria-label="Modos do aplicativo" style={{ ...modeMenuStyle, width: sidebarCollapsed ? 168 : undefined }}>
              {ITEMS.map((item, index) => {
                const active = item.id === mode;
                return (
                  <button
                    ref={(el) => {
                      buttonRefs.current[index] = el;
                    }}
                    key={item.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    aria-current={active ? 'page' : undefined}
                    aria-keyshortcuts={`Alt+${index + 1}`}
                    title={`${item.label} · Alt+${index + 1}`}
                    onClick={() => goTo(item.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        setModeMenuOpen(false);
                        return;
                      }
                      handleKeyDown(event, index);
                    }}
                    style={{
                      ...modeOptionStyle,
                      background: active ? 'var(--lk-accent-soft)' : 'transparent',
                      color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
                      boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                    }}
                  >
                    <Icon name={item.icon} size="sm" />
                    <span style={{ flex: 1 }}>{item.label}</span>
                    {active && <Icon name="Check" size="sm" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <Tooltip label={sidebarCollapsed ? 'Expandir menu' : 'Recolher menu'}>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={sidebarCollapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
            aria-expanded={!sidebarCollapsed}
            title={sidebarCollapsed ? 'Expandir menu' : 'Recolher menu'}
            onClick={toggleSidebarCollapsed}
          >
            <Icon name="ChevR" size="sm" style={{ transform: sidebarCollapsed ? 'none' : 'rotate(180deg)', transition: 'transform 0.12s' }} />
          </Button>
        </Tooltip>
      </div>
    </aside>
  );
}
