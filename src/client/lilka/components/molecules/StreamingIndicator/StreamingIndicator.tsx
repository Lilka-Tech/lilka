import { useContext, useMemo } from 'react';
import { ConversationProgressContext } from '@/client/lilka/contexts/ConversationProgressContext';
import { useReducedDecorativeMotion } from '@/client/lilka/contexts/ConversationReadabilityContext';
import { redactPresentationText } from '@/shared/helpers/presentation-redaction.helper';
import type { StreamingPhase } from './streaming-phase';
import { resolveStreamingStatusPhrases } from './streaming-status-phrases';
import { useActivityPhrase } from './useActivityPhrase';

export type { StreamingPhase } from './streaming-phase';

export interface StreamingIndicatorProps {
  phase?: StreamingPhase;
  toolName?: string;
  /** Project the conversation belongs to. Preferred over the active-project context so the
      streaming-status behavior (fixed vs agent-generated) resolves for the right project. */
  projectId?: string | null;
}

export function StreamingIndicator({ phase: fallbackPhase = 'generating', toolName: fallbackToolName }: StreamingIndicatorProps) {
  const reducedMotion = useReducedDecorativeMotion();
  const progress = useContext(ConversationProgressContext);
  const factualPhase = progress?.phase ?? fallbackPhase;
  const phase: StreamingPhase =
    factualPhase === 'preparing' || factualPhase === 'submitting' || factualPhase === 'waiting-provider'
      ? 'connecting'
      : factualPhase === 'finalizing'
        ? 'generating'
        : factualPhase;
  const toolName = progress?.toolName ?? fallbackToolName;
  const safeToolName = toolName ? redactPresentationText(toolName) : toolName;
  const phrases = useMemo(() => resolveStreamingStatusPhrases(phase, undefined, safeToolName), [phase, safeToolName]);
  const phrase = useActivityPhrase(phrases, progress?.runId ?? progress?.startedAt);
  // The single line is the only indicator, so it must never render empty.
  const visiblePhrase = phrase || phrases[0] || '';

  return (
    <div role="status" aria-live="polite" aria-atomic="true" style={{ padding: '8px 12px', fontSize: 12, overflowWrap: 'anywhere', minWidth: 0 }}>
      <span key={visiblePhrase} className="lk-streaming-phrase" data-motion={reducedMotion ? 'reduce' : 'full'}>
        {visiblePhrase}
      </span>
    </div>
  );
}
