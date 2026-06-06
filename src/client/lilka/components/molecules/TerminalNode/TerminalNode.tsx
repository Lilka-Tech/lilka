import type { CSSProperties } from 'react';
import { Icon } from '../../atoms/Icon';

export type TerminalKind = 'trigger' | 'output';

export interface TerminalNodeProps {
  x: number;
  y: number;
  kind: TerminalKind;
  label: string;
  subtitle: string;
  selected?: boolean;
  onClick?: () => void;
}

/** Width / height contract — kept in sync with `useFlowLayout` and `FlowCanvas`. */
export const TERMINAL_NODE_W = 140;
export const TERMINAL_NODE_H = 56;

function normalizeNodeText(value: string, fallback: string): string {
  return value.trim().replace(/\s+/gu, ' ') || fallback;
}

/**
 * TerminalNode — synthetic START / END node on the flow canvas.
 * Mirrors mock `TerminalNode` (flow-editor.jsx:53-74).
 */
export function TerminalNode({ x, y, kind, label, subtitle, selected = false, onClick }: TerminalNodeProps) {
  const isStart = kind === 'trigger';
  const safeLabel = normalizeNodeText(label, isStart ? 'Início' : 'Fim');
  const safeSubtitle = normalizeNodeText(subtitle, isStart ? 'Entrada do fluxo' : 'Saída do fluxo');
  const stateLabel = selected ? ', selecionado' : '';
  const containerStyle: CSSProperties = {
    position: 'absolute',
    left: x,
    top: y,
    width: TERMINAL_NODE_W,
    height: TERMINAL_NODE_H,
    minHeight: 44,
    background: 'var(--lk-panel)',
    border: `1px dashed ${selected ? 'var(--lk-accent)' : 'var(--lk-border-strong)'}`,
    borderRadius: 'var(--lk-r-md)',
    padding: 10,
    cursor: onClick ? 'pointer' : 'default',
    zIndex: 2,
    boxSizing: 'border-box',
    textAlign: 'left',
    font: 'inherit',
    color: 'inherit',
    overflow: 'hidden',
  };

  return (
    <button
      type="button"
      style={containerStyle}
      onClick={onClick}
      aria-pressed={selected}
      aria-label={`${safeLabel}, ${safeSubtitle}${stateLabel}`}
      title={`${safeLabel} · ${safeSubtitle}`}
      data-selected={selected ? '' : undefined}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
        {isStart ? (
          <Icon name="Flag" aria-hidden="true" style={{ color: 'var(--lk-fg-3)', flex: '0 0 auto' }} />
        ) : (
          <Icon name="Check" aria-hidden="true" style={{ color: 'var(--lk-ok)', flex: '0 0 auto' }} />
        )}
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontWeight: 600, fontSize: 12, lineHeight: 1.25, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{safeLabel}</div>
          <div
            style={{
              fontSize: 10.5,
              lineHeight: 1.3,
              color: 'var(--lk-fg-3)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {safeSubtitle}
          </div>
        </div>
      </div>
      {/* Single port — start exposes right, output exposes left. */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          [isStart ? 'right' : 'left']: -5,
          top: '50%',
          width: 10,
          height: 10,
          borderRadius: 10,
          background: 'var(--lk-bg)',
          border: '1.5px solid var(--lk-border-strong)',
          transform: 'translateY(-50%)',
        }}
      />
    </button>
  );
}
