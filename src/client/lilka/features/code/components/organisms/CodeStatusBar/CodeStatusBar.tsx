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

const visuallyHiddenStyle: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

export interface CodeStatusBarProps {
  line: number;
  column: number;
  activeTargetName?: string;
  onToggleTerminal?: () => void;
  terminalOpen?: boolean;
  visual?: boolean;
}

/**
 * CodeStatusBar — 22px accent-lilac strip at the bottom of the editor
 * column. Reads the real git branch via `gitRouter.currentBranch`.
 */
export function CodeStatusBar({ line, column, activeTargetName = 'Nenhum assistente', onToggleTerminal, terminalOpen, visual = true }: CodeStatusBarProps) {
  const { projectRoot } = useProject();
  const branchQuery = trpc.gitRouter.currentBranch.useQuery({ cwd: projectRoot }, { enabled: !!projectRoot, refetchInterval: 10000 });
  const branch = branchQuery.data?.branch || '—';

  if (!visual) {
    return (
      <div style={visuallyHiddenStyle} role="status" aria-live="polite">
        Branch {branch}. Terminal {terminalOpen ? 'aberto' : 'fechado'}. Linha {line}, coluna {column}. Assistente: {activeTargetName}.
      </div>
    );
  }

  return (
    <div style={barStyle}>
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
          aria-label={terminalOpen ? 'Fechar terminal' : 'Abrir terminal'}
          aria-keyshortcuts="Control+Backquote Meta+Backquote Control+J Meta+J"
          title="Toggle terminal (Ctrl+`) · Focus terminal (Ctrl/Cmd+J)"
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
        {activeTargetName}
      </span>
    </div>
  );
}
