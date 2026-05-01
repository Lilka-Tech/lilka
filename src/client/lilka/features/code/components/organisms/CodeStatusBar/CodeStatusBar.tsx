import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import { trpc } from '@/client/lilka/service';

const barStyle: CSSProperties = {
  height: 22,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg-3)',
  display: 'flex',
  alignItems: 'center',
  padding: '0 10px',
  gap: 12,
  fontSize: 10.5,
  fontFamily: 'var(--lk-ff-mono)',
  flexShrink: 0,
  borderTop: '1px solid var(--lk-border)',
};

export interface CodeStatusBarProps {
  line: number;
  column: number;
  activeTargetName?: string;
  onToggleTerminal?: () => void;
  terminalOpen?: boolean;
}

export function CodeStatusBar({ line, column, activeTargetName = 'Nenhum assistente', onToggleTerminal, terminalOpen }: CodeStatusBarProps) {
  const { projectRoot } = useProject();
  const branchQuery = trpc.gitRouter.currentBranch.useQuery({ cwd: projectRoot }, { enabled: !!projectRoot, refetchInterval: 10000 });
  const branch = branchQuery.data?.branch || '—';

  return (
    <div style={barStyle} role="status" aria-live="polite">
      <span style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--lk-accent)' }}>
        <Icon name="Git" size="sm" />
        {branch}
      </span>
      {onToggleTerminal && (
        <button
          type="button"
          onClick={onToggleTerminal}
          aria-pressed={terminalOpen}
          aria-label={terminalOpen ? 'Fechar terminal' : 'Abrir terminal'}
          aria-keyshortcuts="Control+Backquote Meta+Backquote Control+J Meta+J"
          title="Toggle terminal (Ctrl+`) · Focus terminal (Ctrl/Cmd+J)"
          style={{
            background: terminalOpen ? 'var(--lk-panel)' : 'transparent',
            border: terminalOpen ? '1px solid var(--lk-border)' : '1px solid transparent',
            color: 'var(--lk-fg-3)',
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
      <span style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--lk-accent)' }}>
        <Icon name="Sparkles" size="sm" />
        {activeTargetName}
      </span>
    </div>
  );
}
