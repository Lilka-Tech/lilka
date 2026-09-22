import { trpc } from '@/client/lilka/service';
import { t as uiText } from '@/client/lilka/i18n';

export interface HookInspectionItem {
  id: string;
  sourceScope: string;
  resolutionReason: string;
  conditionOutcome: string;
  order: number;
  tieBreak: string;
  executor: string;
  failurePolicy: string;
  fallback: string | null;
  status: string;
  timingMs: number;
  attempt: number;
  effectSummary: string;
  correlationId: string;
}

export function redactHookInspection(value: string): string {
  return /(secret|token|password|raw memory|bearer)/i.test(value) ? '[REDACTED]' : value;
}

export function HookExecutionInspection({ projectId, items }: { projectId?: string; items?: HookInspectionItem[] }) {
  const useInspectionQuery = trpc.hookConfigurationRouter?.inspectHookExecutions?.useQuery ?? (() => ({ data: undefined }));
  const query = useInspectionQuery(
    { projectId: projectId as string, limit: 50 },
    { enabled: Boolean(projectId && !items) },
  );
  const rows = items ?? (query.data?.items ?? []).map(normalizeTraceItem);
  return (
    <section aria-label={uiText('hooks.inspection.label')}>
      <h3>{uiText('hooks.inspection.title')}</h3>
      {rows.length === 0 ? (
        <p>{uiText('hooks.inspection.empty')}</p>
      ) : (
        rows.map((item) => (
          <article key={item.id} data-hook-execution={item.id}>
            <p>
              <strong>{item.sourceScope}</strong> · {item.resolutionReason}
            </p>
            <dl>
              <dt>{uiText('hooks.inspection.condition')}</dt>
              <dd>{item.conditionOutcome}</dd>
              <dt>{uiText('hooks.editor.order')}</dt>
              <dd>
                {uiText('hooks.inspection.orderValue', { order: item.order, tieBreak: item.tieBreak })}
              </dd>
              <dt>{uiText('hooks.inspection.executor')}</dt>
              <dd>{item.executor}</dd>
              <dt>{uiText('hooks.editor.failure')}</dt>
              <dd>
                {item.failurePolicy}
                {item.fallback ? ` → ${item.fallback}` : ''}
              </dd>
              <dt>{uiText('hooks.inspection.status')}</dt>
              <dd>
                {uiText('hooks.inspection.statusValue', { status: item.status, timingMs: item.timingMs, attempt: item.attempt })}
              </dd>
              <dt>{uiText('hooks.inspection.effect')}</dt>
              <dd>{redactHookInspection(item.effectSummary)}</dd>
              <dt>{uiText('hooks.inspection.correlation')}</dt>
              <dd>{item.correlationId}</dd>
            </dl>
          </article>
        ))
      )}
    </section>
  );
}

function normalizeTraceItem(row: Record<string, unknown>): HookInspectionItem {
  const payload = (row.payload && typeof row.payload === 'object' ? row.payload : {}) as Record<string, unknown>;
  return {
    id: String(row.id ?? ''),
    sourceScope: String(payload.sourceScope ?? 'unknown'),
    resolutionReason: String(payload.resolutionReason ?? 'captured plan'),
    conditionOutcome: String(payload.conditionOutcome ?? 'not recorded'),
    order: Number(payload.order ?? 0),
    tieBreak: String(payload.tieBreak ?? 'stable id'),
    executor: String(payload.executor ?? 'unknown'),
    failurePolicy: String(payload.failurePolicy ?? 'stop'),
    fallback: payload.fallback ? String(payload.fallback) : null,
    status: String(row.status ?? payload.status ?? 'unknown'),
    timingMs: Number(payload.timingMs ?? 0),
    attempt: Number(payload.attempt ?? 1),
    effectSummary: String(payload.effectSummary ?? 'none'),
    correlationId: String(payload.correlationId ?? row.traceId ?? 'unknown'),
  };
}
