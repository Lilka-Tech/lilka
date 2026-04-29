import { Icon } from '../../atoms/Icon';

export interface ParallelContainerProps {
  x: number;
  y: number;
  width: number;
  height: number;
  branches: number;
  selected?: boolean;
  onClick?: () => void;
}

/**
 * ParallelContainer — dashed-accent boundary that wraps parallel branches.
 * Mirrors mock `ParallelContainer` (flow-editor.jsx:76-102).
 */
export function ParallelContainer({ x, y, width, height, branches, selected = false, onClick }: ParallelContainerProps) {
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width,
        height,
        background: 'repeating-linear-gradient(-45deg, var(--lk-bg-2), var(--lk-bg-2) 6px, var(--lk-bg) 6px, var(--lk-bg) 12px)',
        border: `1.5px dashed ${selected ? 'var(--lk-accent-2)' : 'var(--lk-accent)'}`,
        borderRadius: 'var(--lk-r-lg)',
        boxSizing: 'border-box',
        boxShadow: selected ? '0 0 0 3px var(--lk-accent-ring)' : 'none',
        color: 'inherit',
        font: 'inherit',
        textAlign: 'left',
      }}
    >
      <button
        type="button"
        aria-label={`Selecionar paralelo com ${branches} branch${branches === 1 ? '' : 'es'}`}
        aria-pressed={selected}
        onClick={onClick}
        style={{
          position: 'absolute',
          top: -10,
          left: 10,
          zIndex: 4,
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
          cursor: 'pointer',
          font: 'inherit',
        }}
      >
        <Icon name="Split" size="sm" />
        Paralelo
      </button>
      <div
        style={{
          position: 'absolute',
          top: -10,
          right: 10,
          zIndex: 3,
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
