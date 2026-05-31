import { type CSSProperties, type ReactNode, useEffect } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';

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
  position: 'absolute',
  inset: 0,
  background: 'oklch(0.2 0.01 300 / 0.35)',
  display: 'flex',
  justifyContent: 'flex-end',
  zIndex: 60,
};

const panelStyle: CSSProperties = {
  width: 560,
  maxWidth: '95vw',
  height: '100%',
  background: 'var(--lk-panel)',
  borderLeft: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  boxShadow: 'var(--lk-sh-pop)',
  position: 'relative',
  zIndex: 1,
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
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div style={backdropStyle}>
      <button type="button" aria-label={closeBackdropLabel} onClick={onClose} style={backdropButtonStyle} />
      <div style={panelStyle} role="dialog" aria-modal="true" aria-label={ariaLabel}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-border)' }}>
          <Icon name={icon} size="sm" />
          <div style={{ fontWeight: 600, fontSize: 13 }}>{title}</div>
          <div style={{ flex: 1 }} />
          {actions}
          <Button variant="ghost" size="sm" iconOnly leftIcon={<Icon name="X" size="sm" />} onClick={onClose} aria-label="Fechar" />
        </div>
        {children}
      </div>
    </div>
  );
}
