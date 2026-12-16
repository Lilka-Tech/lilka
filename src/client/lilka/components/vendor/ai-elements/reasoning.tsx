import { Brain, ChevronDown } from 'lucide-react';
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { cn } from '@/client/lilka/lib/utils';
import styles from './ai-elements.module.css';
import { DisclosureContent, DisclosureRoot, DisclosureTrigger } from './disclosure';

interface ReasoningContextValue {
  isStreaming: boolean;
  open: boolean;
  durationSec: number | undefined;
}

const ReasoningContext = createContext<ReasoningContextValue>({
  isStreaming: false,
  open: false,
  durationSec: undefined,
});

export interface ReasoningProps {
  isStreaming?: boolean;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  duration?: number;
  className?: string;
  children: ReactNode;
}

export function Reasoning({
  isStreaming = false,
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  duration: controlledDuration,
  className,
  children,
}: ReasoningProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen || isStreaming);
  const [measuredDuration, setMeasuredDuration] = useState<number | undefined>(controlledDuration);
  const startedAtRef = useRef<number | null>(isStreaming ? Date.now() : null);

  const open = controlledOpen ?? uncontrolledOpen;
  const handleOpenChange = (next: boolean) => {
    setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (isStreaming) {
      if (startedAtRef.current === null) startedAtRef.current = Date.now();
      if (controlledOpen === undefined) setUncontrolledOpen(true);
    } else if (startedAtRef.current !== null) {
      const elapsed = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      setMeasuredDuration(elapsed);
      startedAtRef.current = null;
    }
  }, [isStreaming, controlledOpen]);

  return (
    <ReasoningContext.Provider
      value={{
        isStreaming,
        open,
        durationSec: controlledDuration ?? measuredDuration,
      }}
    >
      <DisclosureRoot open={open} onOpenChange={handleOpenChange} data-reasoning-part="" className={cn(styles.reasoningRoot, className)}>
        {children}
      </DisclosureRoot>
    </ReasoningContext.Provider>
  );
}

export interface ReasoningTriggerProps {
  title?: string;
  thinkingLabel?: string;
  durationFormatter?: (seconds: number) => string;
  className?: string;
}

export function ReasoningTrigger({
  title = 'Reasoning',
  thinkingLabel = 'Thinking...',
  durationFormatter = (seconds) => `Thought for ${seconds}s`,
  className,
}: ReasoningTriggerProps) {
  const { isStreaming, durationSec } = useContext(ReasoningContext);
  const label = isStreaming ? thinkingLabel : durationSec ? durationFormatter(durationSec) : title;
  return (
    <DisclosureTrigger className={cn(styles.reasoningTrigger, className)}>
      <Brain size={13} aria-hidden="true" />
      <span className={isStreaming ? 'lk-ai-shimmer' : undefined}>{label}</span>
      <ChevronDown size={13} className={styles.reasoningChevron} aria-hidden="true" />
    </DisclosureTrigger>
  );
}

export interface ReasoningContentProps {
  children: ReactNode;
  className?: string;
}

export function ReasoningContent({ children, className }: ReasoningContentProps) {
  const { isStreaming } = useContext(ReasoningContext);
  return (
    <DisclosureContent className={cn(styles.reasoningContent, className)} aria-live={isStreaming ? 'polite' : undefined}>
      {children}
    </DisclosureContent>
  );
}
