import { memo } from 'react';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Inline } from '@/client/lilka/components/ui/layout';
import { t as uiText } from '@/client/lilka/i18n';
import { buildWorkspaceAssetUrl } from '@/client/lilka/utils/workspace-asset-url';
import styles from './MediaResultPreview.module.css';

export interface MediaRenderItem {
  readonly path: string;
  readonly relativePath?: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly bytes?: number;
  readonly width?: number;
  readonly height?: number;
  readonly durationSeconds?: number;
}

export interface MediaRenderMarker {
  readonly kind: 'image' | 'audio' | 'video';
  readonly model?: string;
  readonly provider?: string;
  readonly prompt?: string;
  readonly items: readonly MediaRenderItem[];
}

function isMediaItem(value: unknown): value is MediaRenderItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return typeof item.path === 'string' && item.path.length > 0 && typeof item.fileName === 'string' && typeof item.mimeType === 'string';
}

const VALID_MEDIA_KINDS = new Set(['image', 'audio', 'video']);

function parseJsonRecord(output: unknown): Record<string, unknown> | null {
  if (typeof output === 'string') {
    const trimmed = output.trim();
    if (!trimmed.startsWith('{') || !trimmed.includes('__lilka_render')) return null;
    try {
      const parsed = JSON.parse(trimmed);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  return output && typeof output === 'object' ? (output as Record<string, unknown>) : null;
}

function optionalStringField(record: Record<string, unknown>, key: string): Record<string, string> {
  const value = record[key];
  return typeof value === 'string' ? { [key]: value } : {};
}

/** Parses a tool output JSON string or object carrying `{ __lilka_render: 'media', ... }`. */
export function parseMediaRenderMarker(output: unknown): MediaRenderMarker | null {
  const record = parseJsonRecord(output);
  if (!record || record.__lilka_render !== 'media') return null;
  if (typeof record.kind !== 'string' || !VALID_MEDIA_KINDS.has(record.kind)) return null;
  if (!Array.isArray(record.items)) return null;
  const items = record.items.filter(isMediaItem);
  if (items.length === 0) return null;
  return {
    kind: record.kind as MediaRenderMarker['kind'],
    ...optionalStringField(record, 'model'),
    ...optionalStringField(record, 'provider'),
    ...optionalStringField(record, 'prompt'),
    items,
  };
}

function formatBytes(bytes?: number): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface MediaResultPreviewProps {
  readonly marker: MediaRenderMarker;
  readonly projectRoot?: string;
}

export const MediaResultPreview = memo(function MediaResultPreview({ marker, projectRoot }: MediaResultPreviewProps) {
  const icon = marker.kind === 'image' ? 'Image' : marker.kind === 'audio' ? 'Music' : 'Video';
  const kindLabel =
    marker.kind === 'image'
      ? uiText('media.preview.kindImage')
      : marker.kind === 'audio'
        ? uiText('media.preview.kindAudio')
        : uiText('media.preview.kindVideo');

  return (
    <div className={styles.card} data-testid={`media-result-preview-${marker.kind}`}>
      <div className={styles.header}>
        <Inline gap={6} align="center">
          <Icon name={icon} size="sm" />
          <Chip tone="accent">{kindLabel}</Chip>
          {marker.model ? <Chip className="lk-mono">{marker.provider ? `${marker.provider}/${marker.model}` : marker.model}</Chip> : null}
        </Inline>
      </div>

      {marker.kind === 'image' ? (
        <div className={styles.imageGrid}>
          {marker.items.map((item) => {
            const url = buildWorkspaceAssetUrl(item.path, projectRoot);
            const downloadUrl = buildWorkspaceAssetUrl(item.path, projectRoot, { download: true });
            const sizeLabel = formatBytes(item.bytes);
            return (
              <figure key={item.path} className={styles.imageTile} style={{ margin: 0 }}>
                <img src={url} alt={marker.prompt || item.fileName} className={styles.image} loading="lazy" />
                <figcaption className={styles.itemFooter}>
                  <span className={`lk-mono ${styles.fileName}`} title={item.path}>
                    {item.relativePath || item.fileName}
                    {sizeLabel ? ` · ${sizeLabel}` : ''}
                  </span>
                  <a href={downloadUrl} download={item.fileName} className={styles.downloadLink}>
                    <Icon name="Download" size="sm" />
                    {uiText('media.preview.download')}
                  </a>
                </figcaption>
              </figure>
            );
          })}
        </div>
      ) : null}

      {marker.kind === 'audio'
        ? marker.items.map((item) => {
            const url = buildWorkspaceAssetUrl(item.path, projectRoot);
            const downloadUrl = buildWorkspaceAssetUrl(item.path, projectRoot, { download: true });
            const sizeLabel = formatBytes(item.bytes);
            return (
              <div key={item.path} className={styles.imageTile}>
                <audio controls preload="metadata" src={url} className={styles.audio}>
                  <track kind="captions" />
                </audio>
                <div className={styles.itemFooter}>
                  <span className={`lk-mono ${styles.fileName}`} title={item.path}>
                    {item.relativePath || item.fileName}
                    {sizeLabel ? ` · ${sizeLabel}` : ''}
                  </span>
                  <a href={downloadUrl} download={item.fileName} className={styles.downloadLink}>
                    <Icon name="Download" size="sm" />
                    {uiText('media.preview.download')}
                  </a>
                </div>
              </div>
            );
          })
        : null}

      {marker.kind === 'video'
        ? marker.items.map((item) => {
            const url = buildWorkspaceAssetUrl(item.path, projectRoot);
            const downloadUrl = buildWorkspaceAssetUrl(item.path, projectRoot, { download: true });
            const sizeLabel = formatBytes(item.bytes);
            return (
              <div key={item.path} className={styles.imageTile}>
                <video controls preload="metadata" src={url} className={styles.video}>
                  <track kind="captions" />
                </video>
                <div className={styles.itemFooter}>
                  <span className={`lk-mono ${styles.fileName}`} title={item.path}>
                    {item.relativePath || item.fileName}
                    {item.durationSeconds ? ` · ${item.durationSeconds}s` : ''}
                    {sizeLabel ? ` · ${sizeLabel}` : ''}
                  </span>
                  <a href={downloadUrl} download={item.fileName} className={styles.downloadLink}>
                    <Icon name="Download" size="sm" />
                    {uiText('media.preview.download')}
                  </a>
                </div>
              </div>
            );
          })
        : null}
    </div>
  );
});
