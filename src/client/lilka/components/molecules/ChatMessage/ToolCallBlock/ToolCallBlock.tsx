import { CollapsibleBlock } from '@client/lilka/components/atoms/CollapsibleBlock/CollapsibleBlock';
import type { PendingApproval } from '@client/lilka/hooks/useStreamEventHandler';
import type { ToolCallState } from '@client/lilka/types';
import type React from 'react';
import { ToolApproval } from '../../ToolApproval/ToolApproval';

export interface NavigateTarget {
  panel: string;
  agencyId?: string;
  agentId?: string;
}

export interface ToolCallBlockProps {
  tc: ToolCallState;
  onNavigate?: (target: NavigateTarget) => void;
  pendingApproval?: PendingApproval;
  onRespondApproval?: (requestId: string, approved: boolean) => void;
}

function getNavigateButtonLabel(entity: string): string {
  switch (entity) {
    case 'agency':
      return 'Ver agência';
    case 'agent':
      return 'Ver agente';
    case 'command':
      return 'Ver comandos';
    case 'step':
      return 'Ver agência';
    default:
      return 'Ver detalhes';
  }
}

export const ToolCallBlock: React.FC<ToolCallBlockProps> = ({
  tc,
  onNavigate,
  pendingApproval,
  onRespondApproval,
}) => {
  const isDone = tc.status === 'done';

  // If this tool call has a pending approval, show the approval UI
  if (pendingApproval && onRespondApproval) {
    return <ToolApproval approval={pendingApproval} onRespond={onRespondApproval} />;
  }

  const result = tc.result as Record<string, unknown> | undefined;
  const navigateTo = result?.navigateTo as
    | { panel: string; agencyId?: string; agentId?: string }
    | undefined;
  const entity = result?.entity as string | undefined;

  const handleNavigate = () => {
    if (!navigateTo || !onNavigate) return;
    onNavigate(navigateTo);
  };

  return (
    <CollapsibleBlock
      variant="tool"
      icon={isDone ? '\u2713' : '\u00B7\u00B7\u00B7'}
      label={tc.toolName}
      isActive={!isDone}
      defaultCollapsed={true}
    >
      {tc.args != null && (
        <div className="toolcall-section">
          <span className="toolcall-section-label">args</span>
          <pre className="toolcall-pre">{JSON.stringify(tc.args, null, 2)}</pre>
        </div>
      )}
      {tc.result != null && (
        <div className="toolcall-section">
          <span className="toolcall-section-label">result</span>
          <pre className="toolcall-pre">
            {typeof tc.result === 'string' ? tc.result : JSON.stringify(tc.result, null, 2)}
          </pre>
        </div>
      )}
      {isDone && navigateTo && entity && onNavigate && (
        <button type="button" className="toolcall-navigate" onClick={handleNavigate}>
          {getNavigateButtonLabel(entity)}
        </button>
      )}
    </CollapsibleBlock>
  );
};
