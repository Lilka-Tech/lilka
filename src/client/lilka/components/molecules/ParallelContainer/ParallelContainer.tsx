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

function branchLabel(branches: number): string {
  const safeBranches = Number.isFinite(branches) ? Math.max(0, Math.floor(branches)) : 0;
  return `${safeBranches} ${safeBranches === 1 ? 'ramo' : 'ramos'}`;
}

/**
 * ParallelContainer — dashed-accent boundary that wraps parallel branches.
 * Mirrors mock `ParallelContainer` (flow-editor.jsx:76-102).
 */
export function ParallelContainer({ x, y, width, height, branches, selected = false, onClick }: ParallelContainerProps) {
  const safeBranchLabel = branchLabel(branches);

  return (
    <fieldset
      aria-label={`Grupo paralelo com ${safeBranchLabel}${selected ? ', selecionado' : ''}`}
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width,
        height,
        minWidth: 120,
        minHeight: 72,
        background: selected ? 'color-mix(in oklab, var(--lk-accent-soft) 54%, transparent)' : 'color-mix(in oklab, var(--lk-bg-2) 74%, transparent)',
        border: `1.5px dashed ${selected ? 'var(--lk-accent-2)' : 'var(--lk-accent)'}`,
        borderRadius: 'var(--lk-r-lg)',
        boxSizing: 'border-box',
        boxShadow: selected ? '0 0 0 3px var(--lk-accent-ring)' : 'none',
        minInlineSize: 0,
        margin: 0,
        padding: 0,
        color: 'inherit',
        font: 'inherit',
        textAlign: 'left',
      }}
    >
      <button
        type="button"
        aria-label={`Selecionar grupo paralelo com ${safeBranchLabel}`}
        aria-pressed={selected}
        onClick={onClick}
        title={`Paralelo · ${safeBranchLabel}`}
        style={{
          position: 'absolute',
          top: -16,
          left: 10,
          zIndex: 4,
          background: 'var(--lk-bg)',
          minWidth: 44,
          minHeight: 32,
          padding: '4px 10px',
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
          maxWidth: 'calc(100% - 20px)',
          overflow: 'hidden',
          whiteSpace: 'nowrap',
        }}
      >
        <Icon name="Split" size="sm" aria-hidden="true" style={{ flex: '0 0 auto' }} />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>Paralelo</span>
      </button>
      <div
        title={safeBranchLabel}
        style={{
          position: 'absolute',
          top: -12,
          right: 10,
          zIndex: 3,
          background: 'var(--lk-bg)',
          padding: '2px 8px',
          fontSize: 10.5,
          color: 'var(--lk-fg-3)',
          maxWidth: 'calc(100% - 20px)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {safeBranchLabel}
      </div>
    </fieldset>
  );
}
