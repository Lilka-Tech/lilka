import { Skeleton } from '@/client/lilka/components/ui/skeleton';
import { t as uiText } from '@/client/lilka/i18n';

export function CodeExplorerTreeSkeleton({ rows = 12 }: { rows?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label={uiText('code.loading.project.files.9b8d15')} style={{ padding: '2px 0' }}>
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} height={18} radius={4} style={{ marginBottom: 3, marginLeft: (index % 5) * 10, width: `${68 + (index % 4) * 8}%` }} />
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
        <Skeleton key={index} height={64} radius="var(--lk-r-md)" />
      ))}
    </div>
  );
}
