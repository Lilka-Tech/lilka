import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { LinkButton } from '@/client/lilka/components/atoms/LinkButton';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import type { DocumentViewerProps } from '../../types';
import { buildWorkspaceAssetUrl } from '../../useWorkspaceAssetUrl';
import styles from './ImageViewer.module.css';

const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

export function ImageViewer({ ctx }: DocumentViewerProps) {
  const [zoomIndex, setZoomIndex] = useState(3);
  const zoom = ZOOM_STEPS[zoomIndex];
  const downloadUrl = buildWorkspaceAssetUrl(ctx.descriptor.path, ctx.projectRoot, { download: true });

  return (
    <div className={styles.wrap}>
      <div className={styles.toolbar} role="toolbar" aria-label={uiText('code.image.tools.c27ae0')}>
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
        <Text as="span" tone="muted" className={styles.zoomLabel}>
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
        <div className={styles.spacer} />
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
      <div className={styles.canvas}>
        <img
          src={ctx.assetUrl}
          alt={ctx.descriptor.name}
          className={styles.image}
          style={{
            width: zoom === 1 ? 'auto' : `${zoom * 100}%`,
            maxWidth: zoom === 1 ? '100%' : 'none',
            maxHeight: zoom === 1 ? '100%' : 'none',
          }}
        />
      </div>
    </div>
  );
}

export default ImageViewer;
