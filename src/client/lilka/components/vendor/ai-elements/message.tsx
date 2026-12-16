import { type ComponentProps, memo, type ReactNode } from 'react';
import { Streamdown, type StreamdownProps } from 'streamdown';
import { cn } from '@/client/lilka/lib/utils';
import styles from './ai-elements.module.css';

export interface MessageProps extends ComponentProps<'div'> {
  from: 'user' | 'assistant' | 'system';
}

export function Message({ from, className, ...props }: MessageProps) {
  return (
    <div data-message-role={from} className={cn(styles.messageRoot, from === 'user' ? styles.messageUser : styles.messageAssistant, className)} {...props} />
  );
}

export interface MessageContentProps extends ComponentProps<'div'> {
  variant?: 'default' | 'user-bubble';
}

export function MessageContent({ variant = 'default', className, ...props }: MessageContentProps) {
  return <div className={cn(styles.messageContent, variant === 'user-bubble' && styles.messageUserBubble, className)} {...props} />;
}

export interface MessageResponseProps extends Omit<StreamdownProps, 'children'> {
  children: string;
  isStreaming?: boolean;
  className?: string;
  fallback?: ReactNode;
}

export const MessageResponse = memo(function MessageResponse({ children, isStreaming = false, className, fallback, ...props }: MessageResponseProps) {
  if (!children.trim()) return <>{fallback ?? null}</>;
  return (
    <div className={cn('lk-streamdown', className)} dir="auto">
      <Streamdown mode={isStreaming ? 'streaming' : 'static'} isAnimating={isStreaming} controls={{ code: true, table: true }} {...props}>
        {children}
      </Streamdown>
    </div>
  );
});
