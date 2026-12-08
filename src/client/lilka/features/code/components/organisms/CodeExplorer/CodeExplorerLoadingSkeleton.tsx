import { Skeleton } from '@/client/lilka/components/ui/skeleton';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './CodeExplorerLoadingSkeleton.module.css';

export function CodeExplorerTreeSkeleton({ rows = 12 }: { rows?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label={uiText('code.loading.project.files.9b8d15')} className={styles.tree}>
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton
          key={index}
          height={18}
          radius={4}
          className={styles.skeletonRow}
          style={{ marginLeft: (index % 5) * 10, width: `${68 + (index % 4) * 8}%` }}
        />
      ))}
    </div>
  );
}

export function CodeExplorerGridSkeleton({ cells = 8 }: { cells?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label={uiText('code.loading.files.5b6171')} className={styles.grid}>
      {Array.from({ length: cells }, (_, index) => (
        <Skeleton key={index} height={64} radius="var(--lk-r-md)" />
      ))}
    </div>
  );
}
