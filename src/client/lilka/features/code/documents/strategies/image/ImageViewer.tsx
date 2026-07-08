import { type CSSProperties, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { DocumentViewerProps } from '../../types';
import { buildWorkspaceAssetUrl } from '../../useWorkspaceAssetUrl';

const wrapStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' };

const toolbarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: '6px 10px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  flexShrink: 0,
};

const canvasStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
  display: 'grid',
  placeItems: 'center',
  padding: 24,
  background: 'var(--lk-bg-3)',
};

const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

export function ImageViewer({ ctx }: DocumentViewerProps) {
  const [zoomIndex, setZoomIndex] = useState(3);
  const zoom = ZOOM_STEPS[zoomIndex];
  const downloadUrl = buildWorkspaceAssetUrl(ctx.descriptor.path, ctx.projectRoot, { download: true });

  return (
    <div style={wrapStyle}>
      <div style={toolbarStyle} role="toolbar" aria-label="Ferramentas da imagem">
        <button
          type="button"
          className="lk-btn lk-ghost lk-sm lk-icon"
          aria-label="Diminuir zoom"
          title="Diminuir zoom"
          onClick={() => setZoomIndex((i) => Math.max(0, i - 1))}
        >
          <Icon name="Minus" size="sm" />
        </button>
        <span style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', fontFamily: 'var(--lk-ff-mono)', minWidth: 44, textAlign: 'center' }}>
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          className="lk-btn lk-ghost lk-sm lk-icon"
          aria-label="Aumentar zoom"
          title="Aumentar zoom"
          onClick={() => setZoomIndex((i) => Math.min(ZOOM_STEPS.length - 1, i + 1))}
        >
          <Icon name="Plus" size="sm" />
        </button>
        <button type="button" className="lk-btn lk-ghost lk-sm" onClick={() => setZoomIndex(3)}>
          Ajustar
        </button>
        <div style={{ flex: 1 }} />
        <button
          type="button"
          className="lk-btn lk-ghost lk-sm"
          onClick={() => ctx.ai.compose('Descreva esta imagem e o que ela contém.', { attachmentPath: ctx.descriptor.path })}
        >
          <Icon name="Sparkles" size="sm" /> Perguntar à IA
        </button>
        <a className="lk-btn lk-ghost lk-sm" href={downloadUrl} download={ctx.descriptor.name}>
          <Icon name="Download" size="sm" /> Baixar
        </a>
      </div>
      <div style={canvasStyle}>
        <img
          src={ctx.assetUrl}
          alt={ctx.descriptor.name}
          style={{
            width: zoom === 1 ? 'auto' : `${zoom * 100}%`,
            maxWidth: zoom === 1 ? '100%' : 'none',
            maxHeight: zoom === 1 ? '100%' : 'none',
            objectFit: 'contain',
            imageRendering: 'auto',
            background: 'repeating-conic-gradient(var(--lk-bg-2) 0% 25%, transparent 0% 50%) 50% / 20px 20px',
            boxShadow: 'var(--lk-shadow-panel, 0 1px 3px rgba(0,0,0,0.12))',
          }}
        />
      </div>
    </div>
  );
}

export default ImageViewer;
