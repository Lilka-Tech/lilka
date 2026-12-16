import { ChevronDown, Sparkles } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/client/lilka/lib/utils';
import styles from './ai-elements.module.css';
import { DisclosureContent, DisclosureRoot, DisclosureTrigger } from './disclosure';

export interface ChainOfThoughtProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  children: ReactNode;
}

export function ChainOfThought({ open, defaultOpen = false, onOpenChange, className, children }: ChainOfThoughtProps) {
  return (
    <DisclosureRoot open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange} className={cn(styles.cotRoot, className)}>
      {children}
    </DisclosureRoot>
  );
}

export interface ChainOfThoughtHeaderProps extends ComponentProps<'button'> {
  isStreaming?: boolean;
  icon?: ReactNode;
}

export function ChainOfThoughtHeader({ isStreaming = false, icon, children, className, ...props }: ChainOfThoughtHeaderProps) {
  return (
    <DisclosureTrigger className={cn(styles.cotHeader, className)} {...props}>
      {isStreaming ? <span className={styles.cotLiveDot} aria-hidden="true" /> : (icon ?? <Sparkles size={13} aria-hidden="true" />)}
      <span className={isStreaming ? 'lk-ai-shimmer' : undefined}>{children}</span>
      <ChevronDown size={13} className={styles.cotChevron} aria-hidden="true" />
    </DisclosureTrigger>
  );
}

export interface ChainOfThoughtContentProps extends ComponentProps<'div'> {}

export function ChainOfThoughtContent({ className, children, ...props }: ChainOfThoughtContentProps) {
  return (
    <DisclosureContent data-activity-dropdown-content="" className={cn(styles.cotContent, className)} {...props}>
      {children}
    </DisclosureContent>
  );
}

export interface ChainOfThoughtStepProps {
  icon?: ReactNode;
  label: ReactNode;
  description?: ReactNode;
  className?: string;
}

export function ChainOfThoughtStep({ icon, label, description, className }: ChainOfThoughtStepProps) {
  return (
    <div className={cn(styles.cotStep, className)}>
      {icon ? <span aria-hidden="true">{icon}</span> : null}
      <div>
        <div>{label}</div>
        {description ? <div className="text-muted-foreground text-xs">{description}</div> : null}
      </div>
    </div>
  );
}
