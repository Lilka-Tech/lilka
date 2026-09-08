import { useConversationPresentation } from '@/client/lilka/contexts/ConversationPresentationContext';

type Usage = { inputTokens?: number; outputTokens?: number; costUsd?: number; costStatus?: 'local' | 'calculated' | 'unavailable' };
const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined);
const formatCost = (value: number) =>
  value > 0 && value < 0.00000001 ? '< 0,00000001' : new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 8 }).format(value);
const format = (value: number | undefined, suffix = '') =>
  value === undefined ? 'Não disponível' : `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(value)}${suffix}`;

export function GenerationMetricsView({
  telemetry,
  usage,
  duration,
  streaming,
}: {
  telemetry?: unknown;
  usage?: Usage | null;
  duration?: string;
  streaming: boolean;
}) {
  const preference = useConversationPresentation();
  if (!preference?.showMetrics) return null;
  const raw = telemetry && typeof telemetry === 'object' ? (telemetry as Record<string, unknown>) : {};
  const measured = raw.version === 1 && raw.source === 'lilka-observed-ai-stream' ? raw : {};
  const interval = number(measured.generationIntervalMs);
  const output = number(measured.outputTokens);
  const rate = !streaming && interval !== undefined && interval > 0 && output !== undefined ? output / (interval / 1000) : undefined;
  const first = !streaming ? number(measured.timeToFirstDeltaMs) : undefined;
  const cost =
    usage?.costStatus === 'local'
      ? 'Local, sem cobrança por token'
      : usage?.costStatus !== 'unavailable' && number(usage?.costUsd) !== undefined
        ? `Estimado: US$ ${formatCost(usage!.costUsd!)}`
        : 'Não disponível';
  return (
    <details aria-label="Métricas de geração" style={{ fontSize: 12, color: 'var(--lk-fg-2)', minWidth: 0, overflowWrap: 'anywhere' }}>
      <summary
        style={{ cursor: 'pointer', minHeight: 32 }}
        title="Média final dos tokens de saída informados pelo provedor nos intervalos observados de emissão. Exclui fila e espera por ferramentas; não é taxa instantânea."
      >
        Métricas · {streaming ? 'aguardando conclusão' : rate === undefined ? 'tokens/s não disponível' : `${format(rate)} tokens/s (média final)`}
      </summary>
      <dl style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 8, margin: '8px 0' }}>
        <dt>Tempo registrado da execução</dt>
        <dd style={{ margin: 0 }}>{duration ?? 'Não disponível'}</dd>
        <dt>Tempo até primeiro token</dt>
        <dd style={{ margin: 0 }}>{format(first, ' ms')}</dd>
        <dt>Tokens de entrada (provedor)</dt>
        <dd style={{ margin: 0 }}>{format(number(usage?.inputTokens))}</dd>
        <dt>Tokens de saída (provedor)</dt>
        <dd style={{ margin: 0 }}>{format(number(usage?.outputTokens))}</dd>
        <dt>Custo</dt>
        <dd style={{ margin: 0 }}>{cost}</dd>
        <dt>Tokens de saída no intervalo medido</dt>
        <dd style={{ margin: 0 }}>{format(output)}</dd>
        <dt>Intervalo de emissão medido</dt>
        <dd style={{ margin: 0 }}>{format(interval, ' ms')}</dd>
      </dl>
      <p style={{ margin: '8px 0' }}>
        Origem: tokens informados pelo provedor; tempos observados localmente pelo Lilka. Primeiro token corresponde ao primeiro delta de texto, raciocínio ou
        argumentos recebido após o envio. Tokens/s refere-se ao modelo principal desta execução, sem somar tokens de subagentes, e usa somente os intervalos
        entre deltas de cada etapa do modelo, sem ferramentas ou fila. Atualização ao concluir, sem estimar tokens por caracteres. Dados ausentes ou incompletos
        permanecem não disponíveis.
      </p>
    </details>
  );
}
