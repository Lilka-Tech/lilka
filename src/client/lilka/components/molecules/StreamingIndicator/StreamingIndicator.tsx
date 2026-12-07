import { useContext, useMemo } from 'react';
import { Text } from '@/client/lilka/components/ui/text';
import { ConversationProgressContext } from '@/client/lilka/contexts/ConversationProgressContext';
import { useReducedDecorativeMotion } from '@/client/lilka/contexts/ConversationReadabilityContext';
import { useDebouncedValue } from '@/client/lilka/hooks/useDebounce';
import { t as uiText } from '@/client/lilka/i18n';
import { redactPresentationText } from '@/shared/helpers/presentation-redaction.helper';
import type { StreamingPhase } from './streaming-phase';
import { resolveStreamingStatusPhrases } from './streaming-status-phrases';
import { useActivityPhrase } from './useActivityPhrase';
import styles from './StreamingIndicator.module.css';

export type { StreamingPhase } from './streaming-phase';

export interface StreamingIndicatorProps {
  phase?: StreamingPhase;
  toolName?: string;
  /** Project the conversation belongs to. Preferred over the active-project context so the
      streaming-status behavior (fixed vs agent-generated) resolves for the right project. */
  projectId?: string | null;
}

/** The phase/tool label can flip on every tool call; wait for a short quiet period before
    switching the visible status so rapid tool bursts do not thrash the single status line. */
const STATUS_DEBOUNCE_MS = 650;
/** Interactive/terminal phase shows immediately so the user is never kept waiting on input. */
const showPhaseImmediately = (phase: StreamingPhase) => phase === 'awaiting-user';

export function StreamingIndicator({ phase: fallbackPhase = 'generating', toolName: fallbackToolName }: StreamingIndicatorProps) {
  const reducedMotion = useReducedDecorativeMotion();
  const progress = useContext(ConversationProgressContext);
  const factualPhase = progress?.phase ?? fallbackPhase;
  const phase: StreamingPhase =
    factualPhase === 'cancelling' || factualPhase === 'preparing' || factualPhase === 'submitting' || factualPhase === 'waiting-provider'
      ? 'connecting'
      : factualPhase === 'finalizing'
        ? 'generating'
        : factualPhase;
  const toolName = progress?.toolName ?? fallbackToolName;
  const safeToolName = toolName ? redactPresentationText(toolName) : toolName;
  // Debounce the derived inputs to the status phrase so the label settles on the latest
  // tool/phase after a brief pause instead of updating on every single tool call.
  const debouncedPhase = useDebouncedValue(phase, STATUS_DEBOUNCE_MS, showPhaseImmediately);
  const debouncedToolName = useDebouncedValue(safeToolName, STATUS_DEBOUNCE_MS);
  const phrases = useMemo(() => resolveStreamingStatusPhrases(debouncedPhase, undefined, debouncedToolName), [debouncedPhase, debouncedToolName]);
  const phrase = useActivityPhrase(phrases, progress?.runId ?? progress?.startedAt);
  // The single line is the only indicator, so it must never render empty.
  const factualLabels: Partial<Record<NonNullable<typeof progress>['phase'], string>> = {
    cancelling: uiText('chat.progress.stopping'),
    submitting: uiText('chat.progress.sending'),
    preparing: uiText('chat.progress.preparingModel'),
    'waiting-provider': uiText('chat.progress.waitingProvider'),
    generating: uiText('chat.progress.generating'),
    finalizing: uiText('chat.progress.finalizing'),
  };
  const factualLabel = progress ? factualLabels[progress.phase] : fallbackPhase === 'connecting' ? uiText('chat.progress.sending') : undefined;
  // Submission/preparation labels bypass the decorative debounce and rotation.
  const visiblePhrase = factualLabel ?? (phrase || phrases[0] || '');

  return (
    <Text as="div" role="status" aria-live="polite" aria-atomic="true" size={12} className={styles.status}>
      <span key={visiblePhrase} className="lk-streaming-phrase" data-motion={reducedMotion ? 'reduce' : 'full'}>
        {visiblePhrase}
      </span>
    </Text>
  );
}
