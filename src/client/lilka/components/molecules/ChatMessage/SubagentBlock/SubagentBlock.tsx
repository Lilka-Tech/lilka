import type { SubagentState } from '@client/lilka/types';
import type React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CollapsibleBlock } from '@/client/lilka/components/molecules/CollapsibleBlock';

// subagent-depth-1: no indent; subagent-depth-2+: indent by spacing-4.
function depthClass(depth: number | undefined): string {
  if (!depth || depth <= 1) return 'ml-0';
  return 'ml-[var(--spacing-4)]';
}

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
      className={depthClass(subagent.depth)}
    >
      <div
        className={
          'text-sm leading-[1.6] text-[var(--on-surface)] opacity-85 ' +
          '[&_p]:my-0 [&_p]:mb-[var(--spacing-1)] [&_p:last-child]:mb-0'
        }
      >
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{subagent.text || '...'}</ReactMarkdown>
      </div>
    </CollapsibleBlock>
  );
};
