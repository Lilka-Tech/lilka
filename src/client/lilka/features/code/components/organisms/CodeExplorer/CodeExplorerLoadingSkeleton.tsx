import type { CSSProperties } from 'react';
import { t as uiText } from '@/client/lilka/i18n';

const blockStyle: CSSProperties = {
  borderRadius: 4,
  background: 'linear-gradient(90deg, var(--lk-bg-3) 0%, var(--lk-border) 50%, var(--lk-bg-3) 100%)',
  backgroundSize: '200% 100%',
  animation: 'lk-streaming-shimmer 1.2s ease-in-out infinite',
};

export function CodeExplorerTreeSkeleton({ rows = 12 }: { rows?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label={uiText('code.loading.project.files.9b8d15')} style={{ padding: '2px 0' }}>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          style={{
            ...blockStyle,
            height: 18,
            marginBottom: 3,
            marginLeft: (index % 5) * 10,
            width: `${68 + (index % 4) * 8}%`,
          }}
        />
      ))}
    </div>
  );
}

export function CodeExplorerGridSkeleton({ cells = 8 }: { cells?: number }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={uiText('code.loading.files.5b6171')}
      style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))', gap: 8, padding: '4px 2px' }}
    >
      {Array.from({ length: cells }, (_, index) => (
        <div key={index} style={{ ...blockStyle, height: 64, borderRadius: 'var(--lk-r-md)' }} />
      ))}
    </div>
  );
}
