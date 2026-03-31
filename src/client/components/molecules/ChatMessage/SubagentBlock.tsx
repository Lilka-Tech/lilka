import type React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { SubagentState } from '../../../hooks/useAgentChat';
import { CollapsibleBlock } from '../../atoms/CollapsibleBlock/CollapsibleBlock';

export const SubagentBlock: React.FC<{ subagent: SubagentState }> = ({ subagent }) => {
  const statusIcon = subagent.status === 'running' ? '...' : subagent.status === 'done' ? 'OK' : '!';
  return (
    <CollapsibleBlock variant="subagent" icon={`[${statusIcon}]`} label={subagent.role} className={`subagent-depth-${subagent.depth}`}>
      <div className="subagent-text">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{subagent.text || '...'}</ReactMarkdown>
      </div>
    </CollapsibleBlock>
  );
};
