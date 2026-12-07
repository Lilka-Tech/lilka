import { Skeleton } from '@/client/lilka/components/ui/skeleton';
import { consoleCatalogToolbarStyle } from '@/client/lilka/features/console/consoleViewLayout';
import styles from './ConsoleCatalogGrid.module.css';
import { Stack } from '@/client/lilka/components/ui/layout';

function CatalogSkeletonCard({ variant }: { variant: number }) {
  return (
    <div className={styles.card} aria-hidden="true">
      <div className={styles.header}>
        <Skeleton width={28} height={28} radius={8} />
        <div className={styles.body}>
          <div className={styles.titleRow}>
            <Skeleton height={12} radius={6} style={{ flex: 1, maxWidth: variant % 3 === 0 ? '58%' : '72%' }} />
            <Skeleton width={52} height={18} radius={999} />
          </div>
          <Skeleton height={10} radius={6} width="46%" />
        </div>
      </div>
      <Skeleton height={10} radius={6} />
      {variant % 2 === 0 ? <Skeleton height={10} radius={6} width="78%" /> : null}
    </div>
  );
}

export function ConsoleCatalogGridSkeleton({
  count = 8,
  showSearch = true,
  'aria-label': ariaLabel,
}: {
  count?: number;
  showSearch?: boolean;
  'aria-label'?: string;
}) {
  return (
    <Stack role="status" aria-busy="true" aria-label={ariaLabel} gap={16}>
      {showSearch ? (
        <div style={consoleCatalogToolbarStyle}>
          <Skeleton height={34} radius="var(--lk-r-sm)" className={styles.skeletonSearch} />
        </div>
      ) : null}
      <div className={styles.grid}>
        {Array.from({ length: count }, (_, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static skeleton placeholders
          <CatalogSkeletonCard key={index} variant={index} />
        ))}
      </div>
    </Stack>
  );
}
