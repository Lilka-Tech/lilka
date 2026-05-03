import type { CSSProperties } from 'react';
import type { GitTreeStatus } from '../../hooks/useGitStatusDecorations';

export interface WorkspaceGitStatusBadgeProps {
  status: GitTreeStatus;
  compact?: boolean;
}

export function WorkspaceGitStatusBadge({ status, compact = false }: WorkspaceGitStatusBadgeProps) {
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
