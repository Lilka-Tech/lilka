import { type CSSProperties } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { t as uiText } from '@/client/lilka/i18n';
import type { DocumentViewerProps } from '../../types';
import { buildWorkspaceAssetUrl } from '../../useWorkspaceAssetUrl';

const wrapStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 24,
  background: 'var(--lk-bg)',
};

export function FallbackViewer({ ctx }: DocumentViewerProps) {
  const downloadUrl = buildWorkspaceAssetUrl(ctx.descriptor.path, ctx.projectRoot, { download: true });
  const ext = ctx.descriptor.extension ? ctx.descriptor.extension.replace('.', '').toUpperCase() : uiText('components.file.aaf389');

  return (
    <div style={wrapStyle}>
      <EmptyState
        icon="File"
        title={ctx.descriptor.name}
        description={uiText('code.there.is.no.dedicated.viewer.for.files.yet.948db5', { value0: ext })}
        density="panel"
        actions={[
          ...(ctx.requestOpenAsText ? [{ label: uiText('code.open.as.text.8222e3'), onClick: ctx.requestOpenAsText }] : []),
          { label: uiText('components.ask.ai.5d7b75'), variant: 'primary' as const, onClick: () => ctx.ai.attachToChat(ctx.descriptor.path) },
          { label: uiText('components.download.aaf7c7'), onClick: () => window.open(downloadUrl, '_blank') },
        ]}
      />
    </div>
  );
}

export default FallbackViewer;
