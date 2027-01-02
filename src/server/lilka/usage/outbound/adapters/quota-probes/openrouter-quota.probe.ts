import type { LiveQuotaProbeSnapshot, QuotaProbeContext, QuotaWindowSnapshot } from '../../../domain/contracts/usage-quota-probe.port';
import { asRecord, readNonEmptyString, sanitizeErrorDetail } from '../external-collectors/collector-file-utils';

const OPENROUTER_KEY_URL = 'https://openrouter.ai/api/v1/key';
const OPENROUTER_TIMEOUT_MS = 8_000;
const RATE_LIMIT_BACKOFF_MS = 5 * 60 * 1000;

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function readFiniteNonNegative(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function parseSpendLimitWindow(payload: Record<string, unknown>): QuotaWindowSnapshot | null {
  const limit = readFiniteNonNegative(payload.limit);
  if (limit === null || limit <= 0) return null;

  const usage = readFiniteNonNegative(payload.usage);
  const remaining = readFiniteNonNegative(payload.limit_remaining);
  const used = usage ?? (remaining !== null ? Math.max(0, limit - remaining) : 0);
  const usedPct = clampPercent((used / limit) * 100);

  return {
    group: 'OpenRouter',
    label: 'Key Spend Limit',
    shortLabel: 'Spend Limit',
    usedPercent: Math.round(usedPct * 100) / 100,
    remainingPercent: Math.round((100 - usedPct) * 100) / 100,
    usedValue: Math.round(used * 10_000) / 10_000,
    limitValue: Math.round(limit * 10_000) / 10_000,
    unit: 'USD',
    resetsAt: readNonEmptyString(payload.limit_reset),
  };
}

function parseFreeDailyWindow(payload: Record<string, unknown>): QuotaWindowSnapshot | null {
  const daily = asRecord(payload.free_model_daily_requests);
  if (!daily) return null;

  const limit = readFiniteNonNegative(daily.limit);
  if (limit === null || limit <= 0) return null;

  const rawUsed = readFiniteNonNegative(daily.used);
  const rawRemaining = readFiniteNonNegative(daily.remaining);
  const used = rawUsed ?? (rawRemaining !== null ? Math.max(0, limit - rawRemaining) : 0);
  const remaining = rawRemaining ?? Math.max(0, limit - used);
  const usedPct = clampPercent((used / limit) * 100);
  const remainingPct = clampPercent((remaining / limit) * 100);

  return {
    group: 'OpenRouter',
    label: 'Free Model Daily Requests',
    shortLabel: 'Free Daily',
    usedPercent: Math.round(usedPct * 10) / 10,
    remainingPercent: Math.round(remainingPct * 10) / 10,
    usedValue: Math.round(used),
    limitValue: Math.round(limit),
    unit: 'requests',
    resetsAt: null,
  };
}

export function parseOpenRouterKeyQuota(data: unknown): { planLabel: string; windows: QuotaWindowSnapshot[] } {
  const root = asRecord(data);
  const payload = asRecord(root?.data) ?? root;
  if (!payload) {
    return { planLabel: 'OpenRouter', windows: [] };
  }

  const planLabel = payload.is_free_tier === true ? 'OpenRouter Free Tier' : 'OpenRouter';
  const windows: QuotaWindowSnapshot[] = [];

  const spendWindow = parseSpendLimitWindow(payload);
  if (spendWindow) windows.push(spendWindow);

  const freeWindow = parseFreeDailyWindow(payload);
  if (freeWindow) windows.push(freeWindow);

  return { planLabel, windows };
}

function isOpenRouterHost(baseUrl: string | null | undefined): boolean {
  const trimmed = readNonEmptyString(baseUrl);
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.hostname === 'openrouter.ai' && (parsed.port === '' || parsed.port === '443');
  } catch {
    return false;
  }
}

export type ProbeOpenRouterQuotaOptions = {
  fetcher?: typeof fetch;
};

export async function probeOpenRouterQuota(context: QuotaProbeContext, options: ProbeOpenRouterQuotaOptions = {}): Promise<LiveQuotaProbeSnapshot> {
  const apiKey = readNonEmptyString(context.openRouterApiKey);
  if (!apiKey) {
    return {
      provider: 'openrouter',
      status: 'unavailable',
      planLabel: 'OpenRouter',
      windows: [],
      errorCode: 'OPENROUTER_KEY_MISSING',
      errorDetail: 'OpenRouter API key is not configured',
      fetchedAtMs: context.nowMs,
      retryAfterMs: null,
    };
  }

  if (!isOpenRouterHost(context.openRouterBaseUrl)) {
    return {
      provider: 'openrouter',
      status: 'unavailable',
      planLabel: 'OpenRouter',
      windows: [],
      errorCode: 'OPENROUTER_HOST_MISMATCH',
      errorDetail: 'Configured base URL does not target openrouter.ai',
      fetchedAtMs: context.nowMs,
      retryAfterMs: null,
    };
  }

  const fetcher = options.fetcher ?? fetch;
  try {
    const response = await fetcher(OPENROUTER_KEY_URL, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${apiKey}`,
        accept: 'application/json',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(OPENROUTER_TIMEOUT_MS),
    });

    if (response.status === 429) {
      return {
        provider: 'openrouter',
        status: 'rate_limited',
        planLabel: context.previous?.planLabel ?? 'OpenRouter',
        windows: context.previous?.windows ?? [],
        errorCode: 'HTTP_429',
        errorDetail: 'Rate limited by OpenRouter; retry in 5m',
        fetchedAtMs: context.previous?.fetchedAtMs ?? context.nowMs,
        retryAfterMs: context.nowMs + RATE_LIMIT_BACKOFF_MS,
      };
    }

    if (!response.ok) {
      return {
        provider: 'openrouter',
        status: 'unavailable',
        planLabel: 'OpenRouter',
        windows: [],
        errorCode: `HTTP_${response.status}`,
        errorDetail: `OpenRouter key endpoint returned HTTP ${response.status}`,
        fetchedAtMs: context.nowMs,
        retryAfterMs: null,
      };
    }

    const payload: unknown = await response.json();
    const { planLabel, windows } = parseOpenRouterKeyQuota(payload);
    return {
      provider: 'openrouter',
      status: 'ok',
      planLabel,
      windows,
      errorCode: null,
      errorDetail: null,
      fetchedAtMs: context.nowMs,
      retryAfterMs: null,
    };
  } catch (error) {
    return {
      provider: 'openrouter',
      status: 'unavailable',
      planLabel: 'OpenRouter',
      windows: [],
      errorCode: 'OPENROUTER_QUOTA_ERROR',
      errorDetail: sanitizeErrorDetail(error, 'Failed to query OpenRouter quota'),
      fetchedAtMs: context.nowMs,
      retryAfterMs: null,
    };
  }
}
