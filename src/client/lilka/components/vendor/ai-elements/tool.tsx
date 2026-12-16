import { Check, ChevronDown, Clock, LoaderCircle, ShieldAlert, TriangleAlert, Wrench } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/client/lilka/lib/utils';
import styles from './ai-elements.module.css';
import { CodeBlock } from './code-block';
import { DisclosureContent, DisclosureRoot, DisclosureTrigger } from './disclosure';

export type ToolUiState = 'input-streaming' | 'input-available' | 'approval-requested' | 'output-available' | 'output-error' | 'output-denied';

export interface ToolProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  embedded?: boolean;
  className?: string;
  'data-tool-call-id'?: string;
  'data-tool-error'?: boolean;
  children: ReactNode;
}

export function Tool({
  open,
  defaultOpen = false,
  onOpenChange,
  embedded = false,
  className,
  'data-tool-call-id': dataToolCallId,
  'data-tool-error': dataToolError,
  children,
}: ToolProps) {
  return (
    <DisclosureRoot
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange}
      data-tool-call-id={dataToolCallId}
      data-tool-error={dataToolError !== undefined ? String(dataToolError) : undefined}
      className={cn(styles.toolRoot, embedded && styles.toolEmbedded, className)}
    >
      {children}
    </DisclosureRoot>
  );
}

export interface ToolHeaderProps extends Omit<ComponentProps<'button'>, 'title'> {
  title: ReactNode;
  target?: string | null;
  state: ToolUiState;
  stateLabel?: string;
  icon?: ReactNode;
}

function defaultStateLabel(state: ToolUiState): string {
  switch (state) {
    case 'input-streaming':
    case 'input-available':
      return 'Running';
    case 'approval-requested':
      return 'Awaiting approval';
    case 'output-available':
      return 'Done';
    case 'output-error':
      return 'Error';
    case 'output-denied':
      return 'Denied';
  }
}

export function ToolHeader({ title, target, state, stateLabel, icon, className, ...props }: ToolHeaderProps) {
  const isError = state === 'output-error' || state === 'output-denied';
  const isRunning = state === 'input-streaming' || state === 'input-available';
  const isApproval = state === 'approval-requested';
  const badgeClass = isRunning ? styles.toolStateRunning : isError ? styles.toolStateError : isApproval ? styles.toolStateApproval : styles.toolStateDone;

  return (
    <DisclosureTrigger className={cn(styles.toolHeader, isError && styles.toolHeaderError, className)} {...props}>
      {icon ?? <Wrench size={13} aria-hidden="true" />}
      <span className={styles.toolTitle}>{title}</span>
      {target ? (
        <span className={styles.toolTarget} title={target}>
          {target}
        </span>
      ) : (
        <span className={styles.toolSpacer} />
      )}
      <span className={cn(styles.toolStateBadge, badgeClass)}>
        {isRunning ? (
          <LoaderCircle size={11} className="animate-spin" aria-hidden="true" />
        ) : state === 'output-denied' ? (
          <ShieldAlert size={11} aria-hidden="true" />
        ) : isError ? (
          <TriangleAlert size={11} aria-hidden="true" />
        ) : isApproval ? (
          <Clock size={11} aria-hidden="true" />
        ) : (
          <Check size={11} aria-hidden="true" />
        )}
        <span>{stateLabel ?? defaultStateLabel(state)}</span>
      </span>
      <ChevronDown size={13} className={styles.toolChevron} aria-hidden="true" />
    </DisclosureTrigger>
  );
}

export interface ToolContentProps extends ComponentProps<'div'> {}

export function ToolContent({ className, children, ...props }: ToolContentProps) {
  return (
    <DisclosureContent className={cn(styles.toolContent, className)} {...props}>
      {children}
    </DisclosureContent>
  );
}

export interface ToolInputProps {
  input: unknown;
  label?: string;
}

export function ToolInput({ input, label = 'Parameters' }: ToolInputProps) {
  const formatted = typeof input === 'string' ? input : JSON.stringify(input, null, 2);
  if (!formatted) return null;
  return (
    <div>
      <div className={styles.toolSectionLabel}>{label}</div>
      <CodeBlock code={formatted} language="json" />
    </div>
  );
}

export interface ToolOutputProps {
  output?: unknown;
  errorText?: string | null;
  label?: string;
}

export function ToolOutput({ output, errorText, label = 'Result' }: ToolOutputProps) {
  const formatted = output === undefined || output === null ? '' : typeof output === 'string' ? output : JSON.stringify(output, null, 2);

  if (!formatted && !errorText) return null;

  return (
    <div>
      <div className={styles.toolSectionLabel}>{label}</div>
      {errorText ? <div className={styles.toolErrorBanner}>{errorText}</div> : null}
      {formatted ? <CodeBlock code={formatted} language="text" /> : null}
    </div>
  );
}
