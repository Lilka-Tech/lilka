import type React from 'react';
import { useState } from 'react';
import { cn } from '@/client/lilka/lib/utils';
import type { PendingApproval } from '../../../features/cowork/hooks/useAgentChat';

export interface ToolApprovalProps {
  approval: PendingApproval;
  onRespond: (requestId: string, approved: boolean) => void;
}

const BTN_BASE =
  'inline-flex cursor-pointer items-center gap-[var(--spacing-1)] rounded-[var(--radius-sm)] border px-[var(--spacing-3)] py-[var(--spacing-1)] text-xs font-medium transition-[background,border-color] duration-[80ms] ease-out';

const BTN_APPROVE =
  'bg-[var(--success-soft-bg)] border-[var(--success-soft-border)] text-[var(--success-soft-fg)] ' +
  'hover:bg-[var(--success-soft-bg-hover)] hover:border-[var(--success-soft-border-strong)]';

const BTN_DENY =
  'bg-[var(--error-soft-bg-hover)] border-[var(--error-soft-border)] text-[var(--error-soft-fg)] ' +
  'hover:bg-[var(--error-soft-border)] hover:border-[var(--error-soft-border-strong)]';

export const ToolApproval: React.FC<ToolApprovalProps> = ({ approval, onRespond }) => {
  const [responding, setResponding] = useState(false);
  const hasArgs = approval.args && Object.keys(approval.args).length > 0;

  const handleRespond = async (approved: boolean) => {
    if (responding) return;
    setResponding(true);
    try {
      await onRespond(approval.requestId, approved);
    } catch {
      setResponding(false); // re-enable on error
    }
  };

  return (
    <div className="mb-[var(--spacing-2)] overflow-hidden rounded-[var(--radius-sm)] border border-[var(--warning-soft-border)] border-l-[3px] border-l-[rgba(250,204,21,0.6)] bg-[var(--warning-soft-bg)]">
      <div className="flex items-center gap-[var(--spacing-2)] px-[var(--spacing-3)] py-[var(--spacing-2)]">
        <span className="flex-shrink-0 text-sm text-[var(--warning-soft-fg)]">&#9888;</span>
        <span className="flex-1 text-xs font-semibold text-[var(--warning-soft-fg)]">
          Aprovar execucao de{' '}
          <span className="font-mono font-medium text-[var(--on-surface)]">
            {approval.toolName}
          </span>
          ?
        </span>
      </div>

      {hasArgs && (
        <div className="px-[var(--spacing-3)] pb-[var(--spacing-2)]">
          <span className="mb-[var(--spacing-1)] block text-xs font-semibold uppercase tracking-[0.05em] text-[var(--warning-soft-fg-muted)]">
            args
          </span>
          <pre className="m-0 max-h-[120px] overflow-y-auto rounded-[4px] bg-[var(--overlay-subtle)] p-[var(--spacing-2)] text-xs text-[var(--on-surface)] [white-space:pre-wrap] [word-break:break-all]">
            {JSON.stringify(approval.args, null, 2)}
          </pre>
        </div>
      )}

      <div className="flex gap-[var(--spacing-2)] border-t border-[var(--warning-soft-border-subtle)] bg-[rgba(250,204,21,0.02)] px-[var(--spacing-3)] py-[var(--spacing-2)]">
        <button
          type="button"
          className={cn(BTN_BASE, BTN_APPROVE)}
          onClick={() => handleRespond(true)}
          disabled={responding}
        >
          Aprovar
        </button>
        <button
          type="button"
          className={cn(BTN_BASE, BTN_DENY)}
          onClick={() => handleRespond(false)}
          disabled={responding}
        >
          Negar
        </button>
      </div>
    </div>
  );
};
