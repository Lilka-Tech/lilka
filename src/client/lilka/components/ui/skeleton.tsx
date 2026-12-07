import type { CSSProperties } from 'react';
import styles from './skeleton.module.css';

export interface SkeletonProps {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
  /** Number of stacked text lines (last line is shorter). */
  lines?: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * Skeleton — the single loading placeholder. Uses the shimmer only when motion
 * is allowed (the global reduced-motion guard disables the animation).
 */
export function Skeleton({ width = '100%', height = 12, radius = 'var(--lk-r-sm)', lines, className, style }: SkeletonProps) {
  if (lines && lines > 1) {
    return (
      <span className={styles.stack} aria-hidden="true">
        {Array.from({ length: lines }, (_, index) => (
          <span
            key={index}
            className={[styles.skeleton, className].filter(Boolean).join(' ')}
            style={{ width: index === lines - 1 ? '62%' : width, height, borderRadius: radius, ...style }}
          />
        ))}
      </span>
    );
  }
  return (
    <span className={[styles.skeleton, className].filter(Boolean).join(' ')} aria-hidden="true" style={{ width, height, borderRadius: radius, ...style }} />
  );
}
