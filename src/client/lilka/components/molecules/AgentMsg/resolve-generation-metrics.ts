import { durationToMilliseconds, estimateGeneratedTokens, metricNumber } from '@/client/lilka/lib/generation-metrics';

export type MetricsUsage = { inputTokens?: number; outputTokens?: number; costUsd?: number; costStatus?: 'local' | 'calculated' | 'unavailable' };

export function resolveGenerationMetrics(input: {
  telemetry?: unknown;
  usage?: MetricsUsage | null;
  duration?: string;
  outputText?: string;
  streaming: boolean;
}) {
  const raw = input.telemetry && typeof input.telemetry === 'object' ? (input.telemetry as Record<string, unknown>) : {};
  const telemetry = raw.version === 1 && ['lilka-observed-ai-stream', 'lilka-observed-generation'].includes(String(raw.source)) ? raw : {};
  const reportedOutput = metricNumber(input.usage?.outputTokens) ?? metricNumber(telemetry.outputTokens);
  const output = reportedOutput ?? metricNumber(telemetry.estimatedOutputTokens) ?? estimateGeneratedTokens(input.outputText ?? '');
  const estimatedOutput = reportedOutput === undefined && output !== undefined;
  const requestDuration = metricNumber(telemetry.requestDurationMs);
  const duration = requestDuration ?? durationToMilliseconds(input.duration);
  const measuredInterval = metricNumber(telemetry.generationIntervalMs);
  const measuredOutput = metricNumber(telemetry.outputTokens);
  const hasEmission = measuredInterval !== undefined && measuredInterval > 0 && measuredOutput !== undefined;
  const denominator = hasEmission ? measuredInterval : duration;
  const numerator = hasEmission ? measuredOutput : output;
  const rate = !input.streaming && denominator !== undefined && denominator > 0 && numerator !== undefined ? (numerator * 1000) / denominator : undefined;
  return {
    output,
    estimatedOutput,
    duration,
    rate,
    estimatedRate: !hasEmission,
    rateBasis: hasEmission ? 'emission' : requestDuration !== undefined ? 'request' : 'recorded',
    firstToken: metricNumber(telemetry.requestTimeToFirstTokenMs) ?? metricNumber(telemetry.timeToFirstDeltaMs),
    firstTokenBasis: metricNumber(telemetry.requestTimeToFirstTokenMs) !== undefined ? 'request' : 'provider',
    input: metricNumber(input.usage?.inputTokens),
  };
}
