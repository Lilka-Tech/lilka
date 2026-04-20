import type React from 'react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/client/lilka/components/ui/collapsible';
import { cn } from '@/client/lilka/lib/utils';

export type CollapsibleVariant = 'thinking' | 'tool' | 'subagent' | 'error';

export interface CollapsibleBlockProps {
  variant: CollapsibleVariant;
  icon: string;
  label: string;
  isActive?: boolean;
  defaultCollapsed?: boolean;
  className?: string;
  children: React.ReactNode;
}

// Variant color tokens (RGB triplets + text color).
// Kept as objects so we can drive background/border via inline CSS custom
// properties without duplicating large Tailwind arbitrary-value class strings.
const VARIANT_TOKENS: Record<CollapsibleVariant, { rgb: string; text: string }> = {
  thinking: { rgb: '250, 204, 21', text: '#e5c244' },
  tool: { rgb: '96, 165, 250', text: '#7aabe8' },
  subagent: { rgb: '6, 182, 212', text: '#4ec8db' },
  error: { rgb: '232, 93, 74', text: 'var(--error)' },
};

export const CollapsibleBlock: React.FC<CollapsibleBlockProps> = ({ variant, icon, label, isActive, defaultCollapsed = false, className, children }) => {
  const tokens = VARIANT_TOKENS[variant];
  const style = {
    '--cb-rgb': tokens.rgb,
    '--cb-text': tokens.text,
  } as React.CSSProperties;

  return (
    <Collapsible
      defaultOpen={!defaultCollapsed}
      style={style}
      className={cn(
        'group/cb mb-2 rounded-sm border-l-2 transition-colors',
        'border-l-[rgba(var(--cb-rgb),0.3)] bg-[rgba(var(--cb-rgb),0.03)]',
        isActive && 'border-l-[rgba(var(--cb-rgb),0.7)] bg-[rgba(var(--cb-rgb),0.04)]',
        className,
      )}
    >
      <CollapsibleTrigger
        className={cn(
          'flex w-full items-center gap-2 rounded-sm border-0 bg-transparent px-3 py-1.5 text-left text-xs transition-colors',
          'text-[color:var(--cb-text)]',
          'hover:bg-[rgba(var(--cb-rgb),0.06)]',
          'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[rgba(var(--cb-rgb),0.4)]',
        )}
      >
        <span
          className={cn(
            'inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-sm px-1 font-mono text-[0.625rem] font-semibold leading-none opacity-90',
            'bg-[rgba(var(--cb-rgb),0.1)]',
            isActive && 'motion-safe:animate-pulse',
          )}
        >
          {icon}
        </span>
        <span className="flex-1 font-medium">{label}</span>
        <span className="inline-flex h-4 w-4 items-center justify-center text-[0.625rem] opacity-40 transition-[opacity,transform] group-hover/cb:opacity-70 group-data-[state=closed]/cb:-rotate-90">
          {'\u25BE'}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent
        className={cn(
          'border-t border-t-[rgba(var(--cb-rgb),0.08)] px-3 py-2',
          'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
        )}
      >
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
};
