import type { CSSProperties } from 'react';
import type { GitTreeStatus } from '../../hooks/useGitStatusDecorations';

export interface WorkspaceGitStatusBadgeProps {
  status: GitTreeStatus;
  compact?: boolean;
  variant?: 'label' | 'dot';
}

export function WorkspaceGitStatusBadge({ status, compact = false, variant = 'label' }: WorkspaceGitStatusBadgeProps) {
  if (variant === 'dot') {
    return (
      <span
        role="img"
        title={status.title}
        aria-label={status.title}
        style={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: status.color,
          flexShrink: 0,
        }}
      />
    );
  }

  const style: CSSProperties = {
    width: compact ? 14 : 16,
    flexShrink: 0,
    color: status.color,
    fontSize: compact ? 9.5 : 10,
    fontWeight: 700,
    textAlign: 'center',
  };

  return (
    <span title={status.title} style={style}>
      {status.label}
    </span>
  );
}
