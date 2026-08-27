import type { CSSProperties } from 'react';
import { AGENT_CHANGE_STATUS_META } from '@/client/lilka/features/code/hooks/useAgentChangeDecorations';
import type { FileChangeStatus } from '@/server/lilka/conversation-changes/domain/types/file-change.types';

export function AgentChangeStatusBadge({ status, compact = false }: { status: FileChangeStatus; compact?: boolean }) {
  const meta = AGENT_CHANGE_STATUS_META[status];
  const dotStyle: CSSProperties = {
    width: 6,
    height: 6,
    borderRadius: '50%',
    background: meta.color,
    flexShrink: 0,
    boxShadow: `0 0 0 1px color-mix(in oklab, ${meta.color} 35%, transparent)`,
  };

  if (compact) {
    return <span role="img" title={meta.title} aria-label={meta.title} style={dotStyle} />;
  }

  return (
    <span title={meta.title} style={{ flexShrink: 0, color: meta.color, fontSize: 9.5, fontWeight: 700, width: 14, textAlign: 'center' }}>
      {meta.label}
    </span>
  );
}
