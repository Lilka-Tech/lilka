import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import type { DocumentViewerProps } from '../../types';

const rootStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' };
const toolbarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '6px 10px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  flexShrink: 0,
};

/** Isolated browser preview for HTML workspace files. */
export function HtmlBrowserViewer({ ctx }: DocumentViewerProps) {
  return (
    <div style={rootStyle}>
      <div style={toolbarStyle} role="toolbar" aria-label={uiText('code.html.preview.e46116')}>
        <Text as="span" size={12} tone="muted">
          <Icon name="Web" size="sm" /> {uiText('components.browser.d4fd11')}
        </Text>
        <div style={{ flex: 1 }} />
        <Button type="button" variant="ghost" size="sm" onClick={ctx.requestOpenAsText}>
          <Icon name="CodeM" size="sm" /> {uiText('code.open.as.text.8222e3')}
        </Button>
      </div>
      <iframe
        title={uiText('code.browser.522650', { value0: ctx.descriptor.name })}
        src={ctx.assetUrl}
        sandbox="allow-forms allow-popups allow-scripts"
        style={{ flex: 1, minHeight: 0, width: '100%', border: 0, background: '#fff' }}
      />
    </div>
  );
}

export default HtmlBrowserViewer;
