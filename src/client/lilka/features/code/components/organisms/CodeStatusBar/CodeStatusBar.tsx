import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';

const barStyle: CSSProperties = {
  height: 22,
  background: 'var(--lk-accent)',
  color: '#fff',
  display: 'flex',
  alignItems: 'center',
  padding: '0 10px',
  gap: 12,
  fontSize: 10.5,
  fontFamily: 'var(--lk-ff-mono)',
  flexShrink: 0,
};

export interface CodeStatusBarProps {
  line: number;
  column: number;
  /** Agency name shown on the right with the Sparkles icon. */
  activeAgencyName?: string;
  /** Short git branch name. */
  branch?: string;
}

/**
 * CodeStatusBar — 22px accent-lilac strip at the bottom of the editor
 * column. Mirrors mock `code-mode.jsx:118-128`.
 */
export function CodeStatusBar({ line, column, activeAgencyName = 'Spec-Driven Dev', branch = 'feat/spec-driven' }: CodeStatusBarProps) {
  return (
    <div style={barStyle} role="status" aria-live="polite">
      <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <Icon name="Git" size="sm" />
        {branch}
      </span>
      <span>✓ 0 errors · 2 warnings</span>
      <span>TypeScript 5.4</span>
      <div style={{ flex: 1 }} />
      <span>
        Ln {line}, Col {column}
      </span>
      <span>UTF-8</span>
      <span>LF</span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <Icon name="Sparkles" size="sm" />
        {activeAgencyName}
      </span>
    </div>
  );
}
