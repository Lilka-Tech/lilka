import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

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
  timingMs: number | null;
  attempt: number;
  effectSummary: string;
  correlationId: string;
}

export function redactHookInspection(value: string): string {
  return /(secret|token|password|raw memory|bearer)/i.test(value) ? '[REDACTED]' : value;
}

export function HookExecutionInspection({
  projectId,
  conversationId,
  taskId,
  items,
}: {
  projectId?: string;
  conversationId?: string;
  taskId?: string;
  items?: HookInspectionItem[];
}) {
  const useInspectionQuery = trpc.hookConfigurationRouter?.inspectHookExecutions?.useQuery ?? (() => ({ data: undefined }));
  const query = useInspectionQuery({ projectId: projectId as string, conversationId, taskId, limit: 50 }, { enabled: Boolean(projectId && !items) });
  const rows = items ?? (query.data?.items ?? []).map(normalizeTraceItem);
  return (
    <section aria-label={uiText('hooks.inspection.label')}>
      <h3>{uiText('hooks.inspection.title')}</h3>
      {'error' in query && query.error ? <p role="alert">{String((query.error as { message?: string }).message ?? 'Hook inspection unavailable')}</p> : null}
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
              <dd>{uiText('hooks.inspection.orderValue', { order: item.order, tieBreak: item.tieBreak })}</dd>
              <dt>{uiText('hooks.inspection.executor')}</dt>
              <dd>{item.executor}</dd>
              <dt>{uiText('hooks.editor.failure')}</dt>
              <dd>
                {item.failurePolicy}
                {item.fallback ? ` → ${item.fallback}` : ''}
              </dd>
              <dt>{uiText('hooks.inspection.status')}</dt>
              <dd>{uiText('hooks.inspection.statusValue', { status: item.status, timingMs: item.timingMs ?? '?', attempt: item.attempt })}</dd>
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
    id: traceString(row.id, ''),
    sourceScope: traceString(payload.sourceScope, 'unknown'),
    resolutionReason: traceString(payload.resolutionReason, 'captured plan'),
    conditionOutcome: traceString(payload.conditionOutcome, formatCondition(payload.condition)),
    order: traceNumber(payload.order, 0),
    tieBreak: traceString(payload.tieBreak, 'stable id'),
    executor: traceString(payload.executor, 'unknown'),
    failurePolicy: traceString(payload.failurePolicy, 'stop'),
    fallback: payload.fallback ? String(payload.fallback) : null,
    status: traceString(row.status ?? payload.status, 'unknown'),
    timingMs: typeof payload.timingMs === 'number' ? payload.timingMs : null,
    attempt: traceNumber(payload.attempt, 1),
    effectSummary: traceString(
      payload.errorCode ?? payload.effectSummary,
      Array.isArray(payload.effectTypes) ? payload.effectTypes.join(', ') || 'none' : 'none',
    ),
    correlationId: traceString(payload.correlationId ?? row.traceId, 'unknown'),
  };
}

function formatCondition(value: unknown): string {
  if (!value || typeof value !== 'object') return 'not recorded';
  const condition = value as { matched?: unknown; expression?: unknown };
  return `${condition.expression ?? 'condition'}: ${condition.matched === true ? 'matched' : 'skipped'}`;
}

function traceString(value: unknown, fallback: string): string {
  return String(value ?? fallback);
}

function traceNumber(value: unknown, fallback: number): number {
  return Number(value ?? fallback);
}
