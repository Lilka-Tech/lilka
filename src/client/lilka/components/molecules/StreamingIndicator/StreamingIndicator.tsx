import { useContext, useEffect, useMemo, useState } from 'react';
import { ConversationProgressContext } from '@/client/lilka/contexts/ConversationProgressContext';
import { useReducedDecorativeMotion } from '@/client/lilka/contexts/ConversationReadabilityContext';
import { useOptionalActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { redactPresentationText } from '@/shared/helpers/presentation-redaction.helper';
import type { StreamingPhase } from './streaming-phase';
import { resolveStreamingStatusPhrases } from './streaming-status-phrases';
import { useActivityPhrase } from './useActivityPhrase';

export type { StreamingPhase } from './streaming-phase';

export interface StreamingIndicatorProps {
  phase?: StreamingPhase;
  toolName?: string;
}

const accessibleLabels: Record<StreamingPhase, string> = {
  connecting: uiText('components.agent.connecting.4e8988'),
  compacting: uiText('components.lilka.is.compressing.the.context.f6c7a6'),
  reasoning: uiText('components.agent.reasoning.22f027'),
  'tool-calling': uiText('components.agent.running.a.tool.db1451'),
  generating: uiText('components.agent.generating.a.response.362141'),
  'awaiting-user': uiText('components.agent.awaiting.your.response.59c9dd'),
};

export function StreamingIndicator({ phase: fallbackPhase = 'generating', toolName: fallbackToolName }: StreamingIndicatorProps) {
  const reducedMotion = useReducedDecorativeMotion();
  const projectId = useOptionalActiveProject()?.projectId;
  const generate = trpc.systemBehaviorRouter.generateActivityMessage.useMutation();
  const [generatedPhrase, setGeneratedPhrase] = useState<string | null>(null);
  const progress = useContext(ConversationProgressContext);
  const factualPhase = progress?.phase ?? fallbackPhase;
  const phase: StreamingPhase =
    factualPhase === 'preparing' || factualPhase === 'submitting' || factualPhase === 'waiting-provider'
      ? 'connecting'
      : factualPhase === 'finalizing'
        ? 'generating'
        : factualPhase;
  const toolName = progress?.toolName ?? fallbackToolName;
  const [now, setNow] = useState(Date.now);
  const hasObservedTime = Boolean(progress?.startedAt || progress?.lastEventAt);
  useEffect(() => {
    if (!hasObservedTime) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasObservedTime]);
  const started = progress?.startedAt ? Date.parse(progress.startedAt) : NaN;
  const last = progress?.lastEventAt ? Date.parse(progress.lastEventAt) : NaN;
  const quietSeconds = Number.isFinite(last) ? Math.max(0, Math.floor((now - last) / 1000)) : undefined;
  const quiet = quietSeconds !== undefined && quietSeconds >= 15;
  const factualLabel =
    factualPhase === 'submitting'
      ? uiText('components.sending.request.1d69ed')
      : factualPhase === 'preparing'
        ? uiText('components.preparing.execution.8a8ad3')
        : factualPhase === 'waiting-provider'
          ? uiText('components.waiting.for.provider.events.4ce03d')
          : factualPhase === 'finalizing'
            ? uiText('components.finalizing.the.execution.record.bbf3ba')
            : accessibleLabels[phase];
  const phaseLabel = factualPhase === 'tool-calling' && toolName ? `${factualLabel}: ${redactPresentationText(toolName)}` : factualLabel;
  const behaviors = trpc.systemBehaviorRouter.querySystemBehaviors.useQuery(projectId ? { projectId } : undefined, {
    staleTime: 60_000,
  });
  const behavior = behaviors.data?.find((item) => item.key === 'streaming-status');
  const phrases = useMemo(
    () => resolveStreamingStatusPhrases(phase, behavior?.enabled === false ? undefined : behavior?.prompts, toolName),
    [behavior?.enabled, behavior?.prompts, phase, toolName],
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
  const phrase = useActivityPhrase(generatedPhrase ? [generatedPhrase] : phrases, progress?.runId ?? progress?.startedAt, reducedMotion);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4, padding: '8px 12px', fontSize: 12, overflowWrap: 'anywhere' }}>
      <div role="status" aria-live="polite" aria-atomic="true">
        <strong>{phaseLabel}</strong>
        {quiet && <span> {uiText('components.no.recent.events.execution.is.still.active.a3290c')}</span>}
      </div>
      <div aria-live="off" style={{ color: 'var(--lk-fg-2)' }}>
        {Number.isFinite(started)
          ? uiText('components.running.time.s.0494b0', { value0: Math.max(0, Math.floor((now - started) / 1000)) })
          : uiText('components.start.time.unavailable.d148a3')}
        {quiet && uiText('components.no.new.events.for.s.311e5f', { value0: quietSeconds })}
      </div>
      {behavior?.enabled !== false && (
        <span
          key={phrase}
          className="lk-streaming-status-text"
          data-motion={reducedMotion ? 'reduce' : 'full'}
          aria-hidden="true"
          style={{ color: 'var(--lk-fg-3)' }}
          title={uiText('components.presentation.phrase.the.observed.state.appears.above.70bd84')}
        >
          {uiText('components.presentation.phrase.003768')} {phrase}
        </span>
      )}
    </div>
  );
}
