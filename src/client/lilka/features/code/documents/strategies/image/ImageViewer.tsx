import { type CSSProperties, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { LinkButton } from '@/client/lilka/components/atoms/LinkButton';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import type { DocumentViewerProps } from '../../types';
import { buildWorkspaceAssetUrl } from '../../useWorkspaceAssetUrl';

const wrapStyle: CSSProperties = { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' };

const toolbarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  minWidth: 0,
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
      <div style={toolbarStyle} role="toolbar" aria-label={uiText('code.image.tools.c27ae0')}>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={uiText('components.zoom.out.6a1d87')}
          title={uiText('components.zoom.out.6a1d87')}
          onClick={() => setZoomIndex((i) => Math.max(0, i - 1))}
        >
          <Icon name="Minus" size="sm" />
        </Button>
        <Text as="span" tone="muted" style={{ fontSize: 11.5, fontFamily: 'var(--lk-ff-mono)', minWidth: 44, textAlign: 'center' }}>
          {Math.round(zoom * 100)}%
        </Text>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          iconOnly
          aria-label={uiText('components.zoom.in.3f2e3f')}
          title={uiText('components.zoom.in.3f2e3f')}
          onClick={() => setZoomIndex((i) => Math.min(ZOOM_STEPS.length - 1, i + 1))}
        >
          <Icon name="Plus" size="sm" />
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setZoomIndex(3)}>
          {uiText('components.fit.8a91ae')}
        </Button>
        <div style={{ flex: 1 }} />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => ctx.ai.compose('Descreva esta imagem e o que ela contém.', { attachmentPath: ctx.descriptor.path })}
        >
          <Icon name="Sparkles" size="sm" /> {uiText('components.ask.ai.5d7b75')}
        </Button>
        <LinkButton variant="ghost" size="sm" href={downloadUrl} download={ctx.descriptor.name}>
          <Icon name="Download" size="sm" /> {uiText('components.download.aaf7c7')}
        </LinkButton>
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
