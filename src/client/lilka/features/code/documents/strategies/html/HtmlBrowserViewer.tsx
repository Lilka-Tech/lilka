import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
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
      <div style={toolbarStyle} role="toolbar" aria-label="Visualização HTML">
        <span style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>
          <Icon name="Web" size="sm" /> Navegador
        </span>
        <div style={{ flex: 1 }} />
        <button type="button" className="lk-btn lk-ghost lk-sm" onClick={ctx.requestOpenAsText}>
          <Icon name="CodeM" size="sm" /> Abrir como texto
        </button>
      </div>
      <iframe
        title={`Navegador: ${ctx.descriptor.name}`}
        src={ctx.assetUrl}
        sandbox="allow-forms allow-popups allow-scripts"
        style={{ flex: 1, minHeight: 0, width: '100%', border: 0, background: '#fff' }}
      />
    </div>
  );
}

export default HtmlBrowserViewer;
