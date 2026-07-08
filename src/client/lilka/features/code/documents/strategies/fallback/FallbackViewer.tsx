import { type CSSProperties } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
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
  const ext = ctx.descriptor.extension ? ctx.descriptor.extension.replace('.', '').toUpperCase() : 'Arquivo';

  return (
    <div style={wrapStyle}>
      <EmptyState
        icon="File"
        title={ctx.descriptor.name}
        description={`Ainda não há um visualizador dedicado para arquivos ${ext}. Você pode abrir como texto, baixar ou pedir ajuda à IA.`}
        density="panel"
        actions={[
          ...(ctx.requestOpenAsText ? [{ label: 'Abrir como texto', onClick: ctx.requestOpenAsText }] : []),
          { label: 'Perguntar à IA', variant: 'primary' as const, onClick: () => ctx.ai.attachToChat(ctx.descriptor.path) },
          { label: 'Baixar', onClick: () => window.open(downloadUrl, '_blank') },
        ]}
      />
    </div>
  );
}

export default FallbackViewer;
