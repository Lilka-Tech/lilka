import type { PendingApproval } from '@client/lilka/hooks/useStreamEventHandler';
import type { ToolCallState } from '@client/lilka/types';
import type React from 'react';
import { CollapsibleBlock } from '@/client/lilka/components/molecules/CollapsibleBlock';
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
        <div className="mb-[var(--spacing-2)] last:mb-0">
          <span className="mb-[var(--spacing-1)] block text-xs font-semibold uppercase tracking-[0.05em] text-[var(--on-surface-variant)] opacity-70">
            args
          </span>
          <pre className="m-0 max-h-[150px] overflow-y-auto rounded-[var(--radius-sm)] border border-[var(--tint-white-subtle)] bg-[var(--overlay-code)] p-[var(--spacing-2)] font-mono text-xs leading-[1.5] text-[var(--on-surface)] [white-space:pre-wrap] [word-break:break-all]">
            {JSON.stringify(tc.args, null, 2)}
          </pre>
        </div>
      )}
      {tc.result != null && (
        <div className="mb-[var(--spacing-2)] last:mb-0">
          <span className="mb-[var(--spacing-1)] block text-xs font-semibold uppercase tracking-[0.05em] text-[var(--on-surface-variant)] opacity-70">
            result
          </span>
          <pre className="m-0 max-h-[150px] overflow-y-auto rounded-[var(--radius-sm)] border border-[var(--tint-white-subtle)] bg-[var(--overlay-code)] p-[var(--spacing-2)] font-mono text-xs leading-[1.5] text-[var(--on-surface)] [white-space:pre-wrap] [word-break:break-all]">
            {typeof tc.result === 'string' ? tc.result : JSON.stringify(tc.result, null, 2)}
          </pre>
        </div>
      )}
      {isDone && navigateTo && entity && onNavigate && (
        <button
          type="button"
          className={
            'block w-full cursor-pointer border-0 border-t border-t-[var(--accent-blue-bg)] bg-transparent ' +
            'rounded-none rounded-b-[var(--radius-sm)] ' +
            'px-[var(--spacing-3)] py-[6px] text-left text-xs font-medium text-primary ' +
            'transition-[background,color] duration-[80ms] ease-out ' +
            'hover:bg-[var(--accent-blue-bg-subtle)] hover:text-[var(--accent-blue-strong)] ' +
            'focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_1px_rgba(96,165,250,0.4)]'
          }
          onClick={handleNavigate}
        >
          {getNavigateButtonLabel(entity)}
        </button>
      )}
    </CollapsibleBlock>
  );
};
