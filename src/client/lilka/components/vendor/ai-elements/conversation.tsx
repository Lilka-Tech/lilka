import { ArrowDown } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { StickToBottom, useStickToBottomContext } from 'use-stick-to-bottom';
import { cn } from '@/client/lilka/lib/utils';
import styles from './ai-elements.module.css';

export type ConversationProps = ComponentProps<typeof StickToBottom>;

export function Conversation({ className, ...props }: ConversationProps) {
  return <StickToBottom className={cn(styles.conversationRoot, className)} initial="smooth" resize="smooth" role="log" {...props} />;
}

export type ConversationContentProps = ComponentProps<typeof StickToBottom.Content>;

export function ConversationContent({ className, ...props }: ConversationContentProps) {
  return <StickToBottom.Content className={cn(styles.conversationViewport, className)} {...props} />;
}

export interface ConversationScrollButtonProps extends ComponentProps<'button'> {
  label?: ReactNode;
}

export function ConversationScrollButton({ className, label, onClick, ...props }: ConversationScrollButtonProps) {
  const { isAtBottom, scrollToBottom } = useStickToBottomContext();
  if (isAtBottom) return null;
  return (
    <button
      type="button"
      className={cn(styles.conversationScrollBtn, className)}
      onClick={(event) => {
        scrollToBottom();
        onClick?.(event);
      }}
      {...props}
    >
      <ArrowDown size={14} aria-hidden="true" />
      {label ? <span>{label}</span> : null}
    </button>
  );
}
