import type React from 'react';
import type { PendingApproval } from '../../../modes/cowork/hooks/useAgentChat';
import './ToolApproval.css';

export interface ToolApprovalProps {
  approval: PendingApproval;
  onRespond: (requestId: string, approved: boolean) => void;
}

export const ToolApproval: React.FC<ToolApprovalProps> = ({ approval, onRespond }) => {
  const hasArgs = approval.args && Object.keys(approval.args).length > 0;

  return (
    <div className="tool-approval">
      <div className="tool-approval__header">
        <span className="tool-approval__icon">&#9888;</span>
        <span className="tool-approval__title">
          Aprovar execucao de <span className="tool-approval__tool-name">{approval.toolName}</span>?
        </span>
      </div>

      {hasArgs && (
        <div className="tool-approval__args">
          <span className="tool-approval__args-label">args</span>
          <pre className="tool-approval__args-pre">
            {JSON.stringify(approval.args, null, 2)}
          </pre>
        </div>
      )}

      <div className="tool-approval__actions">
        <button
          type="button"
          className="tool-approval__btn tool-approval__btn--approve"
          onClick={() => onRespond(approval.requestId, true)}
        >
          Aprovar
        </button>
        <button
          type="button"
          className="tool-approval__btn tool-approval__btn--deny"
          onClick={() => onRespond(approval.requestId, false)}
        >
          Negar
        </button>
      </div>
    </div>
  );
};
