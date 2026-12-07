import { type CSSProperties, type ReactNode, useEffect, useId, useRef } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';

export interface DrawerShellProps {
  title: string;
  icon: IconName;
  ariaLabel: string;
  closeBackdropLabel: string;
  onClose: () => void;
  actions?: ReactNode;
  children: ReactNode;
}

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.35)',
  display: 'flex',
  justifyContent: 'flex-end',
  zIndex: 'var(--lk-z-modal)',
  overflow: 'hidden',
};

const panelStyle: CSSProperties = {
  width: 'min(560px, calc(100vw - 16px))',
  maxWidth: '100vw',
  height: '100dvh',
  background: 'var(--lk-panel)',
  borderLeft: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  boxShadow: 'var(--lk-sh-pop)',
  position: 'relative',
  zIndex: 1,
  minWidth: 0,
};

const backdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

export function DrawerShell({ title, icon, ariaLabel, closeBackdropLabel, onClose, actions, children }: DrawerShellProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus();
    return () => previouslyFocused?.focus();
  }, []);

  return (
    <div style={backdropStyle}>
      <button type="button" aria-label={closeBackdropLabel} onClick={onClose} style={backdropButtonStyle} />
      <div ref={panelRef} style={panelStyle} role="dialog" aria-modal="true" aria-label={ariaLabel} aria-labelledby={titleId} tabIndex={-1}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)', minWidth: 0 }}>
          <Icon name={icon} size="sm" />
          <Text id={titleId} as="div" size={13} weight={600} style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {title}
          </Text>
          <div style={{ flex: 1 }} />
          {actions}
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            leftIcon={<Icon name="X" size="sm" />}
            onClick={onClose}
            aria-label={uiText('chat.close.030ba4', { value0: title.toLowerCase() })}
          />
        </div>
        {children}
      </div>
    </div>
  );
}
