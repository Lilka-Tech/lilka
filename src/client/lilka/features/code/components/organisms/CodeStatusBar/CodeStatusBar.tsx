import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import { trpc } from '@/client/lilka/service';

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
  onToggleTerminal?: () => void;
  terminalOpen?: boolean;
}

/**
 * CodeStatusBar — 22px accent-lilac strip at the bottom of the editor
 * column. Reads the real git branch via `gitRouter.currentBranch`.
 */
export function CodeStatusBar({ line, column, activeAgencyName = 'Spec-Driven Dev', onToggleTerminal, terminalOpen }: CodeStatusBarProps) {
  const { projectRoot } = useProject();
  const branchQuery = trpc.gitRouter.currentBranch.useQuery({ cwd: projectRoot }, { enabled: !!projectRoot, refetchInterval: 10000 });
  const branch = branchQuery.data?.branch || '—';

  return (
    <div style={barStyle} role="status" aria-live="polite">
      <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <Icon name="Git" size="sm" />
        {branch}
      </span>
      <span>✓ 0 errors · 2 warnings</span>
      <span>TypeScript 5.4</span>
      {onToggleTerminal && (
        <button
          type="button"
          onClick={onToggleTerminal}
          aria-pressed={terminalOpen}
          title="Toggle terminal (Ctrl+`)"
          style={{
            background: terminalOpen ? 'rgba(255,255,255,0.2)' : 'transparent',
            border: 0,
            color: '#fff',
            fontFamily: 'inherit',
            fontSize: 10.5,
            cursor: 'pointer',
            padding: '0 6px',
            height: 18,
            borderRadius: 3,
            display: 'flex',
            alignItems: 'center',
            gap: 4,
          }}
        >
          <Icon name="Terminal" size="sm" />
          Terminal
        </button>
      )}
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
