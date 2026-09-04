import { useEffect, useMemo, useState } from 'react';
import { trpc } from '@/client/lilka/service';
import { resolveStreamingStatusPhrases } from './streaming-status-phrases';

export type StreamingPhase = 'connecting' | 'compacting' | 'reasoning' | 'tool-calling' | 'generating' | 'awaiting-user';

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

export function StreamingIndicator({ phase = 'generating', toolName }: StreamingIndicatorProps) {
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
    if (phrases.length < 2 || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const interval = globalThis.setInterval(() => setPhraseIndex((current) => (current + 1) % phrases.length), 8_000);
    return () => globalThis.clearInterval(interval);
  }, [phrases]);

  const phrase = phrases[phraseIndex] ?? phrases[0];

  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '8px 12px',
        fontSize: 12,
      }}
      role="status"
      aria-label={accessibleLabels[phase]}
    >
      <span key={phrase} className="lk-streaming-status-text" aria-hidden="true">
        {phrase}
      </span>
    </div>
  );
}
