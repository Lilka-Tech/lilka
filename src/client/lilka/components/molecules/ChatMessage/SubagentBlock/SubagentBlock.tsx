import { CollapsibleBlock } from '@client/lilka/components/atoms/CollapsibleBlock/CollapsibleBlock';
import type { SubagentState } from '@client/lilka/types';
import type React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export const SubagentBlock: React.FC<{ subagent: SubagentState }> = ({ subagent }) => {
  const statusIcon =
    subagent.status === 'running'
      ? '\u00B7\u00B7\u00B7'
      : subagent.status === 'done'
        ? '\u2713'
        : '\u2715';
  return (
    <CollapsibleBlock
      variant="subagent"
      icon={statusIcon}
      label={subagent.role}
      className={`subagent-depth-${subagent.depth}`}
    >
      <div className="subagent-text">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{subagent.text || '...'}</ReactMarkdown>
      </div>
    </CollapsibleBlock>
  );
};
