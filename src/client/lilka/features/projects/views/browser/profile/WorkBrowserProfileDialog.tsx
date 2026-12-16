import { type CSSProperties, useEffect } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { WorkBrowserProfilePanel, type WorkBrowserProfileTabId } from './WorkBrowserProfilePanel';

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 1000,
  background: 'rgba(0, 0, 0, 0.45)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 16,
};

const dialogStyle: CSSProperties = {
  width: 'min(680px, 100%)',
  maxHeight: '85vh',
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-panel-solid, var(--lk-bg))',
  border: '1px solid var(--lk-border)',
  borderRadius: 12,
  boxShadow: 'var(--lk-sh-pop, 0 18px 48px rgba(0,0,0,0.35))',
  overflow: 'hidden',
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '12px 16px',
  borderBottom: '1px solid var(--lk-border)',
};

const bodyStyle: CSSProperties = {
  padding: 16,
  overflowY: 'auto',
  flex: 1,
};

export function WorkBrowserProfileDialog({
  open,
  projectId,
  initialTab = 'overview',
  onClose,
  onProfileMutated,
  onReloadTabs,
}: {
  open: boolean;
  projectId: string;
  initialTab?: WorkBrowserProfileTabId;
  onClose: () => void;
  onProfileMutated?: () => void;
  onReloadTabs?: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  return (
    <div style={backdropStyle} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={uiText('browser.profile.title')} style={dialogStyle} onClick={(event) => event.stopPropagation()}>
        <div style={headerStyle}>
          <Inline gap={8} align="center">
            <Icon name="Web" size="sm" style={{ color: 'var(--lk-accent)' }} />
            <Text size={13} weight={600}>
              {uiText('browser.profile.title')}
            </Text>
          </Inline>
          <button
            type="button"
            aria-label={uiText('browser.webmcp.close')}
            onClick={onClose}
            style={{
              width: 26,
              height: 26,
              borderRadius: 6,
              border: 0,
              background: 'transparent',
              color: 'var(--lk-fg-3)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <Icon name="X" size="sm" />
          </button>
        </div>
        <div style={bodyStyle}>
          <WorkBrowserProfilePanel projectId={projectId} initialTab={initialTab} onProfileMutated={onProfileMutated} onReloadTabs={onReloadTabs} />
        </div>
      </div>
    </div>
  );
}
