import { useContext, useEffect, useMemo, useState } from 'react';
import { ConversationProgressContext } from '@/client/lilka/contexts/ConversationProgressContext';
import { useReducedDecorativeMotion } from '@/client/lilka/contexts/ConversationReadabilityContext';
import { trpc } from '@/client/lilka/service';
import { redactPresentationText } from '@/shared/helpers/presentation-redaction.helper';
import type { StreamingPhase } from './streaming-phase';
import { resolveStreamingStatusPhrases } from './streaming-status-phrases';

export type { StreamingPhase } from './streaming-phase';

export interface StreamingIndicatorProps {
  phase?: StreamingPhase;
  toolName?: string;
}

const accessibleLabels: Record<StreamingPhase, string> = {
  connecting: 'Agente conectando',
  compacting: 'Lilka compactando o contexto',
  reasoning: 'Agente raciocinando',
  'tool-calling': 'Agente executando uma ferramenta',
  generating: 'Agente gerando a resposta',
  'awaiting-user': 'Agente aguardando sua resposta',
};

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
      ? 'Enviando solicitação'
      : factualPhase === 'preparing'
        ? 'Preparando a execução'
        : factualPhase === 'waiting-provider'
          ? 'Aguardando eventos do provedor'
          : factualPhase === 'finalizing'
            ? 'Finalizando o registro da execução'
            : accessibleLabels[phase];
  const phaseLabel = factualPhase === 'tool-calling' && toolName ? `${factualLabel}: ${redactPresentationText(toolName)}` : factualLabel;
  const behaviors = trpc.systemBehaviorRouter.querySystemBehaviors.useQuery(undefined, {
    staleTime: 60_000,
  });
  const behavior = behaviors.data?.find((item) => item.key === 'streaming-status');
  const phrases = useMemo(
    () => resolveStreamingStatusPhrases(phase, behavior?.enabled === false ? undefined : behavior?.prompts, toolName),
    [behavior?.enabled, behavior?.prompts, phase, toolName],
  );
  const [phraseIndex, setPhraseIndex] = useState(0);

  useEffect(() => {
    setPhraseIndex(0);
    if (phrases.length < 2 || reducedMotion) return;
    const interval = globalThis.setInterval(() => setPhraseIndex((current) => (current + 1) % phrases.length), 8_000);
    return () => globalThis.clearInterval(interval);
  }, [phrases, reducedMotion]);

  const phrase = phrases[phraseIndex] ?? phrases[0];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4, padding: '8px 12px', fontSize: 12, overflowWrap: 'anywhere' }}>
      <div role="status" aria-live="polite" aria-atomic="true">
        <strong>{phaseLabel}</strong>
        {quiet && <span> · Sem eventos recentes; a execução continua ativa.</span>}
      </div>
      <div aria-live="off" style={{ color: 'var(--lk-fg-2)' }}>
        {Number.isFinite(started) ? `Tempo em execução: ${Math.max(0, Math.floor((now - started) / 1000))} s.` : 'Tempo de início não disponível.'}
        {quiet && ` Sem novos eventos há ${quietSeconds} s.`}
      </div>
      {behavior?.enabled !== false && (
        <span
          key={phrase}
          className="lk-streaming-status-text"
          data-motion={reducedMotion ? 'reduce' : 'full'}
          aria-hidden="true"
          style={{ color: 'var(--lk-fg-3)' }}
          title="Frase de apresentação. O estado observado aparece acima."
        >
          Frase de apresentação: {phrase}
        </span>
      )}
    </div>
  );
}
