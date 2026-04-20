import { Icon } from '../../atoms/Icon';

export type ParallelJoinKind = 'all' | 'first';

export interface ParallelContainerProps {
  x: number;
  y: number;
  width: number;
  height: number;
  branches: number;
  joinKind?: ParallelJoinKind;
}

/**
 * ParallelContainer — dashed-accent boundary that wraps parallel branches.
 * Mirrors mock `ParallelContainer` (flow-editor.jsx:76-102).
 */
export function ParallelContainer({ x, y, width, height, branches, joinKind = 'all' }: ParallelContainerProps) {
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width,
        height,
        background: 'repeating-linear-gradient(-45deg, var(--lk-bg-2), var(--lk-bg-2) 6px, var(--lk-bg) 6px, var(--lk-bg) 12px)',
        border: '1.5px dashed var(--lk-accent)',
        borderRadius: 'var(--lk-r-lg)',
        zIndex: 1,
        boxSizing: 'border-box',
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: -10,
          left: 10,
          background: 'var(--lk-bg)',
          padding: '1px 8px',
          borderRadius: 4,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          color: 'var(--lk-accent)',
          fontSize: 11,
          fontWeight: 600,
          border: '1px solid var(--lk-accent)',
        }}
      >
        <Icon name="Split" size="sm" />
        Paralelo · join: {joinKind}
      </div>
      <div
        style={{
          position: 'absolute',
          top: -10,
          right: 10,
          background: 'var(--lk-bg)',
          padding: '1px 8px',
          fontSize: 10.5,
          color: 'var(--lk-fg-3)',
        }}
      >
        {branches} branches
      </div>
    </div>
  );
}
