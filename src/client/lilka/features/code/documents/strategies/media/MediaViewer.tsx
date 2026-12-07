import { type CSSProperties } from 'react';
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
  gap: 6,
  padding: '6px 10px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  flexShrink: 0,
};

const stageStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
  display: 'grid',
  placeItems: 'center',
  padding: 24,
  background: 'var(--lk-bg-3)',
};

export function MediaViewer({ ctx }: DocumentViewerProps) {
  const isVideo = ctx.descriptor.mimeType.startsWith('video/');
  const downloadUrl = buildWorkspaceAssetUrl(ctx.descriptor.path, ctx.projectRoot, { download: true });

  return (
    <div style={wrapStyle}>
      <div style={toolbarStyle} role="toolbar" aria-label={uiText('code.media.tools.35114f')}>
        <Icon name={isVideo ? 'Film' : 'Music'} size="sm" />
        <Text as="span" size={12} tone="secondary" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ctx.descriptor.name}</Text>
        <div style={{ flex: 1 }} />
        <Button type="button" variant="ghost" size="sm" onClick={() => ctx.ai.attachToChat(ctx.descriptor.path)}>
          <Icon name="Sparkles" size="sm" /> {uiText('chat.add.to.chat.a253ae')}
        </Button>
        <LinkButton variant="ghost" size="sm" href={downloadUrl} download={ctx.descriptor.name}>
          <Icon name="Download" size="sm" /> {uiText('components.download.aaf7c7')}
        </LinkButton>
      </div>
      <div style={stageStyle}>
        {isVideo ? (
          // biome-ignore lint/a11y/useMediaCaption: user media files rarely ship caption tracks
          <video src={ctx.assetUrl} controls style={{ maxWidth: '100%', maxHeight: '100%', borderRadius: 8, background: '#000' }}>
            {uiText('code.your.environment.does.not.support.video.playback.91e01e')}
          </video>
        ) : (
          // biome-ignore lint/a11y/useMediaCaption: audio files have no caption track
          <audio src={ctx.assetUrl} controls style={{ width: 'min(560px, 100%)' }}>
            {uiText('code.your.environment.does.not.support.audio.playback.19b958')}
          </audio>
        )}
      </div>
    </div>
  );
}

export default MediaViewer;
