import { useContext, useEffect, useMemo, useState } from 'react';
import { ConversationProgressContext } from '@/client/lilka/contexts/ConversationProgressContext';
import { useReducedDecorativeMotion } from '@/client/lilka/contexts/ConversationReadabilityContext';
import { useOptionalActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { trpc } from '@/client/lilka/service';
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

export function StreamingIndicator({ phase: fallbackPhase = 'generating', toolName: fallbackToolName, projectId: projectIdProp }: StreamingIndicatorProps) {
  const reducedMotion = useReducedDecorativeMotion();
  const activeProjectId = useOptionalActiveProject()?.projectId;
  const generate = trpc.systemBehaviorRouter.generateActivityMessage.useMutation();
  const [generatedPhrase, setGeneratedPhrase] = useState<string | null>(null);
  const progress = useContext(ConversationProgressContext);
  // Resolve the streaming-status behavior for the conversation's own project so a
  // per-project "agent" mode choice is honored, not the unrelated active project.
  const projectId = progress?.projectId ?? projectIdProp ?? activeProjectId;
  const factualPhase = progress?.phase ?? fallbackPhase;
  const phase: StreamingPhase =
    factualPhase === 'preparing' || factualPhase === 'submitting' || factualPhase === 'waiting-provider'
      ? 'connecting'
      : factualPhase === 'finalizing'
        ? 'generating'
        : factualPhase;
  const toolName = progress?.toolName ?? fallbackToolName;
  const safeToolName = toolName ? redactPresentationText(toolName) : toolName;
  const behaviors = trpc.systemBehaviorRouter.querySystemBehaviors.useQuery(projectId ? { projectId } : undefined, {
    staleTime: 60_000,
  });
  const behavior = behaviors.data?.find((item) => item.key === 'streaming-status');
  const phrases = useMemo(
    () => resolveStreamingStatusPhrases(phase, behavior?.enabled === false ? undefined : behavior?.prompts, safeToolName),
    [behavior?.enabled, behavior?.prompts, phase, safeToolName],
  );
  const generateAsync = generate.mutateAsync;
  useEffect(() => {
    setGeneratedPhrase(null);
    if (behavior?.mode !== 'agent' || !behavior.enabled || !progress?.runId) return;
    let stopped = false;
    let busy = false;
    const refresh = async () => {
      if (busy) return;
      busy = true;
      try {
        const value = await generateAsync({ runId: progress.runId! });
        if (!stopped) setGeneratedPhrase(value.text);
      } catch {
        if (!stopped) setGeneratedPhrase(null);
      } finally {
        busy = false;
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 15_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [behavior?.mode, behavior?.enabled, progress?.runId, generateAsync]);
  const phrase = useActivityPhrase(generatedPhrase ? [generatedPhrase] : phrases, progress?.runId ?? progress?.startedAt);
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
