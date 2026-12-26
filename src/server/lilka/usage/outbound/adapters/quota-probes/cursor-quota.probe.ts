import type { LiveQuotaProbeSnapshot, QuotaProbeContext, QuotaWindowSnapshot } from '../../../domain/contracts/usage-quota-probe.port';
import { asRecord, readNonEmptyString, sanitizeErrorDetail } from '../external-collectors/collector-file-utils';
import { buildCursorApiHeaders, readCursorSessionAuth, resolveCursorStateDbPath } from '../external-collectors/cursor-usage.collector';

const CURSOR_USAGE_SUMMARY_URL = 'https://cursor.com/api/usage-summary';
const CURSOR_QUOTA_TIMEOUT_MS = 10_000;
const RATE_LIMIT_BACKOFF_MS = 5 * 60 * 1000;

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function isUsdWindowEnabled(obj: Record<string, unknown>, requireExplicitEnabled: boolean): boolean {
  return requireExplicitEnabled ? Boolean(obj.enabled) : obj.enabled !== false;
}

function parseUsdWindow(
  obj: Record<string, unknown> | null,
  requireExplicitEnabled: boolean,
  config: { group: string; label: string; shortLabel: string; precisionFactor: number; resetsAt: string | null },
): QuotaWindowSnapshot | null {
  if (!obj || !isUsdWindowEnabled(obj, requireExplicitEnabled)) return null;

  const limitCents = Number(obj.limit);
  if (!Number.isFinite(limitCents) || limitCents <= 0) return null;

  const usedUsd = (Number(obj.used ?? 0) || 0) / 100;
  const limitUsd = limitCents / 100;
  const pct = clampPercent((usedUsd / limitUsd) * 100);
  const f = config.precisionFactor;

  return {
    group: config.group,
    label: config.label,
    shortLabel: config.shortLabel,
    usedPercent: Math.round(pct * f) / f,
    remainingPercent: Math.round((100 - pct) * f) / f,
    usedValue: Math.round(usedUsd * 100) / 100,
    limitValue: Math.round(limitUsd * 100) / 100,
    unit: 'USD',
    resetsAt: config.resetsAt,
  };
}

function parsePlanPercentageWindows(planObj: Record<string, unknown> | null, resetsAt: string | null): QuotaWindowSnapshot[] {
  if (!planObj || planObj.enabled === false) return [];
  const planMetrics: Array<[string, string]> = [
    ['autoPercentUsed', 'Cursor Models (Auto)'],
    ['apiPercentUsed', 'API / Named Models'],
  ];
  const windows: QuotaWindowSnapshot[] = [];
  for (const [key, label] of planMetrics) {
    const val = Number(planObj[key]);
    if (!Number.isFinite(val)) continue;
    const clamped = clampPercent(val);
    windows.push({
      group: 'Included',
      label,
      shortLabel: label,
      usedPercent: Math.round(clamped * 10) / 10,
      remainingPercent: Math.round((100 - clamped) * 10) / 10,
      resetsAt,
    });
  }
  return windows;
}

export function parseCursorQuotaSummary(data: unknown): { planLabel: string; windows: QuotaWindowSnapshot[] } {
  const root = asRecord(data);
  if (!root) {
    return { planLabel: 'Cursor', windows: [] };
  }

  const resetsAt = readNonEmptyString(root.billingCycleEnd);
  const membership = readNonEmptyString(root.membershipType);
  const planLabel = membership ? `Cursor ${membership.charAt(0).toUpperCase()}${membership.slice(1)}` : 'Cursor';
  const individualUsage = asRecord(root.individualUsage);
  const windows: QuotaWindowSnapshot[] = [];

  const overallWindow = parseUsdWindow(asRecord(individualUsage?.overall), false, {
    group: 'Individual Plan',
    label: 'Monthly Cycle (Individual)',
    shortLabel: 'Monthly Cycle',
    precisionFactor: 100,
    resetsAt,
  });
  if (overallWindow) windows.push(overallWindow);
  windows.push(...parsePlanPercentageWindows(asRecord(individualUsage?.plan), resetsAt));

  const onDemandWindow = parseUsdWindow(asRecord(individualUsage?.onDemand), true, {
    group: 'On-Demand',
    label: 'On-Demand',
    shortLabel: 'On-Demand',
    precisionFactor: 10,
    resetsAt,
  });
  if (onDemandWindow) windows.push(onDemandWindow);

  return { planLabel, windows };
}

function buildCursorUnavailableSnapshot(nowMs: number, errorCode: string, errorDetail: string): LiveQuotaProbeSnapshot {
  return {
    provider: 'cursor',
    status: 'unavailable',
    planLabel: 'Cursor',
    windows: [],
    errorCode,
    errorDetail,
    fetchedAtMs: nowMs,
    retryAfterMs: null,
  };
}

export type ProbeCursorQuotaOptions = {
  fetcher?: typeof fetch;
};

export async function probeCursorQuota(context: QuotaProbeContext, options: ProbeCursorQuotaOptions = {}): Promise<LiveQuotaProbeSnapshot> {
  const stateDbPath = await resolveCursorStateDbPath(context.homeDir);
  const auth = await readCursorSessionAuth(stateDbPath);
  if (!auth) {
    return buildCursorUnavailableSnapshot(context.nowMs, 'CURSOR_AUTH_MISSING', 'Local Cursor access token not found in state.vscdb');
  }
  if (auth.expMs !== null && auth.expMs <= context.nowMs) {
    return buildCursorUnavailableSnapshot(context.nowMs, 'CURSOR_AUTH_EXPIRED', 'Local Cursor access token is expired');
  }

  const fetcher = options.fetcher ?? fetch;
  try {
    const response = await fetcher(CURSOR_USAGE_SUMMARY_URL, {
      method: 'GET',
      headers: buildCursorApiHeaders(auth.cookie, false),
      redirect: 'error',
      signal: AbortSignal.timeout(CURSOR_QUOTA_TIMEOUT_MS),
    });

    if (response.status === 429) {
      return {
        provider: 'cursor',
        status: 'rate_limited',
        planLabel: context.previous?.planLabel ?? 'Cursor',
        windows: context.previous?.windows ?? [],
        errorCode: 'HTTP_429',
        errorDetail: 'Rate limited by Cursor; retry in 5m',
        fetchedAtMs: context.previous?.fetchedAtMs ?? context.nowMs,
        retryAfterMs: context.nowMs + RATE_LIMIT_BACKOFF_MS,
      };
    }

    if (!response.ok) {
      return buildCursorUnavailableSnapshot(context.nowMs, `HTTP_${response.status}`, `Cursor usage summary returned HTTP ${response.status}`);
    }

    const { planLabel, windows } = parseCursorQuotaSummary(await response.json());
    return {
      provider: 'cursor',
      status: 'ok',
      planLabel,
      windows,
      errorCode: null,
      errorDetail: null,
      fetchedAtMs: context.nowMs,
      retryAfterMs: null,
    };
  } catch (error) {
    return buildCursorUnavailableSnapshot(context.nowMs, 'CURSOR_QUOTA_ERROR', sanitizeErrorDetail(error, 'Failed to query Cursor quota'));
  }
}
