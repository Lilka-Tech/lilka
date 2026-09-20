import { consoleCatalogToolbarStyle } from '@/client/lilka/features/console/consoleViewLayout';
import styles from './ConsoleCatalogGrid.module.css';

function CatalogSkeletonCard({ variant }: { variant: number }) {
  return (
    <div className={styles.card} aria-hidden="true">
      <div className={styles.header}>
        <div className={styles.icon} />
        <div className={styles.body}>
          <div className={styles.titleRow}>
            <div className={`${styles.line} ${styles.title}`} style={variant % 3 === 0 ? { maxWidth: '58%' } : undefined} />
            <div className={`${styles.line} ${styles.badge}`} />
          </div>
          <div className={`${styles.line} ${styles.meta}`} />
        </div>
      </div>
      <div className={`${styles.line} ${styles.desc}`} />
      {variant % 2 === 0 ? <div className={`${styles.line} ${styles.descShort}`} /> : null}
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
    <div role="status" aria-busy="true" aria-label={ariaLabel} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {showSearch ? (
        <div style={consoleCatalogToolbarStyle}>
          <div className={styles.searchSkeleton} style={{ flex: '1 1 240px' }} />
        </div>
      ) : null}
      <div className={styles.grid}>
        {Array.from({ length: count }, (_, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static skeleton placeholders
          <CatalogSkeletonCard key={index} variant={index} />
        ))}
      </div>
    </div>
  );
}
