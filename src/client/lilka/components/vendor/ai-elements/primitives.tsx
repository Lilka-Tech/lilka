import { Bookmark, ShieldCheck, Terminal as TerminalIcon } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/client/lilka/lib/utils';
import styles from './ai-elements.module.css';

export interface TerminalProps {
  output: string;
  title?: string;
  className?: string;
}

export function Terminal({ output, title = 'Terminal', className }: TerminalProps) {
  return (
    <div className={cn(styles.terminalRoot, className)}>
      <div className={styles.terminalHeader}>
        <TerminalIcon size={12} aria-hidden="true" />
        <span>{title}</span>
      </div>
      <pre className={styles.terminalOutput}>{output}</pre>
    </div>
  );
}

export function Checkpoint({ className, children, ...props }: ComponentProps<'div'>) {
  return (
    <div className={cn(styles.checkpointRoot, className)} {...props}>
      <div aria-hidden="true" className={styles.checkpointRule} />
      {children}
      <div aria-hidden="true" className={styles.checkpointRule} />
    </div>
  );
}

export function CheckpointIcon() {
  return <Bookmark size={12} aria-hidden="true" />;
}

export function CheckpointTrigger({ className, children, ...props }: ComponentProps<'button'>) {
  return (
    <button type="button" className={cn(styles.checkpointTrigger, className)} {...props}>
      {children}
    </button>
  );
}

export function Confirmation({ className, children, ...props }: ComponentProps<'section'>) {
  return (
    <section className={cn(styles.confirmationRoot, className)} {...props}>
      {children}
    </section>
  );
}

export function ConfirmationTitle({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn(styles.confirmationTitle, className)}>
      <ShieldCheck size={14} aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

export function ConfirmationRequest({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn(styles.confirmationBody, className)}>{children}</div>;
}

export function ConfirmationActions({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn(styles.confirmationActions, className)}>{children}</div>;
}
