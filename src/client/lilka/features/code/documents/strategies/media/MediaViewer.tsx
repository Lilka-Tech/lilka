import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { LinkButton } from '@/client/lilka/components/atoms/LinkButton';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import type { DocumentViewerProps } from '../../types';
import { buildWorkspaceAssetUrl } from '../../useWorkspaceAssetUrl';
import styles from './MediaViewer.module.css';

export function MediaViewer({ ctx }: DocumentViewerProps) {
  const isVideo = ctx.descriptor.mimeType.startsWith('video/');
  const downloadUrl = buildWorkspaceAssetUrl(ctx.descriptor.path, ctx.projectRoot, { download: true });

  return (
    <div className={styles.wrap}>
      <div className={styles.toolbar} role="toolbar" aria-label={uiText('code.media.tools.35114f')}>
        <Icon name={isVideo ? 'Film' : 'Music'} size="sm" />
        <Text as="span" size={12} tone="secondary" className={styles.title}>
          {ctx.descriptor.name}
        </Text>
        <div className={styles.spacer} />
        <Button type="button" variant="ghost" size="sm" onClick={() => ctx.ai.attachToChat(ctx.descriptor.path)}>
          <Icon name="Sparkles" size="sm" /> {uiText('chat.add.to.chat.a253ae')}
        </Button>
        <LinkButton variant="ghost" size="sm" href={downloadUrl} download={ctx.descriptor.name}>
          <Icon name="Download" size="sm" /> {uiText('components.download.aaf7c7')}
        </LinkButton>
      </div>
      <div className={styles.stage}>
        {isVideo ? (
          // biome-ignore lint/a11y/useMediaCaption: user media files rarely ship caption tracks
          <video src={ctx.assetUrl} controls className={styles.video}>
            {uiText('code.your.environment.does.not.support.video.playback.91e01e')}
          </video>
        ) : (
          // biome-ignore lint/a11y/useMediaCaption: audio files have no caption track
          <audio src={ctx.assetUrl} controls className={styles.audio}>
            {uiText('code.your.environment.does.not.support.audio.playback.19b958')}
          </audio>
        )}
      </div>
    </div>
  );
}

export default MediaViewer;
