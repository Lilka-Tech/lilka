import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Tooltip } from '@/client/lilka/components/atoms/Tooltip';
import type { AppMode } from '@/client/lilka/contexts/AppModeContext';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { InboxBadge } from '@/client/lilka/features/inbox/InboxBadge';
import { personalSettingsPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';
import { OPEN_INBOX_MODAL_EVENT } from '@/client/lilka/lib/events';

const PANEL_BACKDROP_Z_INDEX = 89;
const PANEL_Z_INDEX = 90;
const PANEL_WIDTH = 220;

function userInitials(name: string | undefined, email: string | undefined): string {
  const source = name?.trim() || email?.trim() || '?';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

const panelStyle: CSSProperties = {
  position: 'fixed',
  width: PANEL_WIDTH,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border-strong)',
  borderRadius: 10,
  boxShadow: 'var(--lk-sh-3)',
  zIndex: PANEL_Z_INDEX,
  overflow: 'hidden',
  padding: 6,
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
};

const rowButtonStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  width: '100%',
  minHeight: 38,
  padding: '8px 10px',
  border: 0,
  background: 'transparent',
  textAlign: 'left',
  fontSize: 12.5,
  color: 'var(--lk-fg)',
  cursor: 'pointer',
  borderRadius: 6,
  fontFamily: 'inherit',
};

export interface ElectronProfileMenuProps {
  onNavigate: (mode: AppMode) => void;
}

export function ElectronProfileMenu({ onNavigate }: ElectronProfileMenuProps) {
  const navigate = useNavigate();
  const { isAuthenticated, user } = useAuth();
  const displayName = user && 'name' in user ? user.name : undefined;
  const displayEmail = user && 'email' in user ? user.email : undefined;

  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [floatingStyle, setFloatingStyle] = useState<CSSProperties | null>(null);

  const close = useCallback(() => setOpen(false), []);

  const updateFloatingStyle = useCallback(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    const rect = wrapper.getBoundingClientRect();
    const edgePadding = 8;
    const gap = 6;
    const viewportWidth = window.innerWidth;
    const left = Math.min(Math.max(edgePadding, rect.right - PANEL_WIDTH), Math.max(edgePadding, viewportWidth - PANEL_WIDTH - edgePadding));
    setFloatingStyle({ top: rect.bottom + gap, left });
  }, []);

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
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [close, open]);

  const run = (fn: () => void) => {
    close();
    fn();
  };

  return (
    <div ref={wrapperRef} style={{ position: 'relative' }}>
      <Tooltip label={isAuthenticated ? (displayName ?? uiText('components.account.4d0751')) : uiText('components.account.4d0751')}>
        <button
          type="button"
          className="lk-electron-titlebar__item lk-electron-titlebar__profile"
          aria-label={uiText('components.account.menu.19e22d')}
          aria-haspopup="menu"
          aria-expanded={open}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setOpen((current) => !current)}
        >
          <span className="lk-electron-titlebar__profile-avatar" aria-hidden="true">
            {isAuthenticated ? userInitials(displayName, displayEmail) : <Icon name="User" size="sm" style={{ width: 14, height: 14 }} />}
          </span>
        </button>
      </Tooltip>

      {open &&
        createPortal(
          <>
            <button
              type="button"
              aria-label={uiText('layouts.close.account.menu.782b61')}
              onClick={close}
              style={{ position: 'fixed', inset: 0, zIndex: PANEL_BACKDROP_Z_INDEX, border: 0, background: 'transparent', padding: 0, cursor: 'default' }}
            />
            <div
              role="menu"
              aria-label={uiText('components.account.4d0751')}
              style={{ ...panelStyle, ...floatingStyle, visibility: floatingStyle ? 'visible' : 'hidden' }}
            >
              <button
                type="button"
                role="menuitem"
                style={rowButtonStyle}
                onClick={() => run(() => window.dispatchEvent(new CustomEvent(OPEN_INBOX_MODAL_EVENT)))}
              >
                <span className="lk-electron-titlebar__icon-wrap">
                  <Icon name="Bell" size="sm" style={{ width: 14, height: 14 }} />
                  <InboxBadge />
                </span>

                {uiText('inbox.notifications.e9c967')}
              </button>
              <button type="button" role="menuitem" style={rowButtonStyle} onClick={() => run(() => onNavigate('marketplace'))}>
                <Icon name="Market" size="sm" style={{ width: 14, height: 14 }} />
                Marketplace
              </button>
              <button type="button" role="menuitem" style={rowButtonStyle} onClick={() => run(() => onNavigate('console'))}>
                <Icon name="Box" size="sm" style={{ width: 14, height: 14 }} />
                Console
              </button>
              <button type="button" role="menuitem" style={rowButtonStyle} onClick={() => run(() => navigate(personalSettingsPath('account')))}>
                <Icon name="User" size="sm" style={{ width: 14, height: 14 }} />

                {uiText('settings.profile.d197d5')}
              </button>
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}
