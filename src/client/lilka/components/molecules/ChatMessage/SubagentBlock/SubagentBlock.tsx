import type { SubagentState } from '@client/lilka/types';
import type React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CollapsibleBlock } from '@/client/lilka/components/molecules/CollapsibleBlock';
import { cn } from '@/client/lilka/lib/utils';

// Editorial hierarchy for nested subagents: amber left-rail + indent.
// depth-1: flush; depth-2+: indent by spacing-4 with a stronger amber rail.
function depthClass(depth: number | undefined): string {
  if (!depth || depth <= 1) return 'ml-0 border-l-2 border-accent/40 pl-3';
  return 'ml-4 border-l-2 border-accent pl-3';
}

export const SubagentBlock: React.FC<{ subagent: SubagentState }> = ({ subagent }) => {
  const statusIcon = subagent.status === 'running' ? '\u00B7\u00B7\u00B7' : subagent.status === 'done' ? '\u2713' : '\u2715';
  return (
    <div className={depthClass(subagent.depth)}>
      <div className="mb-1 font-mono text-[10px] uppercase tracking-[0.08em] text-fg-subtle">{subagent.role}</div>
      <CollapsibleBlock variant="subagent" icon={statusIcon} label={subagent.role}>
        <div
          className={cn(
            'font-editorial text-sm leading-[1.7] text-fg [&_p]:my-0 [&_p]:mb-1 [&_p:last-child]:mb-0',
            '[&_strong]:font-semibold [&_strong]:not-italic [&_strong]:font-sans [&_strong]:text-fg',
            '[&_code]:font-mono [&_code]:not-italic [&_code]:text-fg',
          )}
        >
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{subagent.text || '\u2026'}</ReactMarkdown>
        </div>
      </CollapsibleBlock>
    </div>
  );
};
