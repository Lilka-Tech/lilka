import { Injectable } from '@nestjs/common';
import { type LiveQuotaProbeSnapshot, type QuotaProbeContext, UsageQuotaProbePort } from '../../../domain/contracts/usage-quota-probe.port';
import { LIVE_QUOTA_PROVIDERS, type LiveQuotaProvider } from '../../../domain/enums/usage-source-kind.enum';
import { sanitizeErrorDetail } from '../external-collectors/collector-file-utils';
import { probeAntigravityQuota } from './antigravity-quota.probe';
import { probeCursorQuota } from './cursor-quota.probe';
import { probeHttpRateLimitQuota } from './http-ratelimit-quota.probe';
import { probeKiroQuota } from './kiro-quota.probe';
import { probeOpenRouterQuota } from './openrouter-quota.probe';

export const QUOTA_PROBE_TTL_MS = 2 * 60 * 1000;
export const QUOTA_RATE_LIMIT_BACKOFF_MS = 5 * 60 * 1000;

export type QuotaProbeHandler = (context: QuotaProbeContext) => Promise<LiveQuotaProbeSnapshot>;

const NON_TRANSIENT_ERROR_CODES = new Set([
  'CURSOR_AUTH_MISSING',
  'CURSOR_AUTH_EXPIRED',
  'KIRO_AUTH_MISSING',
  'KIRO_DATA_DIR_INVALID',
  'AGY_NOT_FOUND',
  'OPENROUTER_KEY_MISSING',
  'OPENROUTER_HOST_MISMATCH',
  'READINESS_FILE_MISSING',
  'NO_REPORTED_QUOTAS',
  'UNSUPPORTED_PROVIDER',
]);

const DEFAULT_PLAN_LABELS: Record<LiveQuotaProvider, string> = {
  openrouter: 'OpenRouter',
  antigravity: 'Antigravity',
  cursor: 'Cursor',
  kiro: 'Kiro',
  'http-ratelimit': 'HTTP Rate Limits',
};

const DEFAULT_PROBE_HANDLERS: Record<LiveQuotaProvider, QuotaProbeHandler> = {
  openrouter: probeOpenRouterQuota,
  antigravity: probeAntigravityQuota,
  cursor: probeCursorQuota,
  kiro: probeKiroQuota,
  'http-ratelimit': probeHttpRateLimitQuota,
};

function isCachedSnapshotValid(context: QuotaProbeContext): boolean {
  const prev = context.previous;
  if (context.force || !prev) return false;
  if (prev.status === 'rate_limited' && prev.retryAfterMs !== null && context.nowMs < prev.retryAfterMs) {
    return true;
  }
  return prev.status === 'ok' && context.nowMs - prev.fetchedAtMs < QUOTA_PROBE_TTL_MS;
}

function isTransientFailure(result: LiveQuotaProbeSnapshot): boolean {
  if (result.status !== 'unavailable') return false;
  return !result.errorCode || !NON_TRANSIENT_ERROR_CODES.has(result.errorCode);
}

function toStaleSnapshot(previous: LiveQuotaProbeSnapshot, errorCode: string | null, errorDetail: string | null): LiveQuotaProbeSnapshot {
  return {
    ...previous,
    status: 'stale',
    errorCode: errorCode ?? 'QUOTA_PROBE_ERROR',
    errorDetail,
    retryAfterMs: null,
  };
}

function isRateLimitError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as Record<string, unknown>;
  return record.status === 429 || record.code === 'HTTP_429';
}

function hasCachedWindows(previous: LiveQuotaProbeSnapshot | null | undefined): previous is LiveQuotaProbeSnapshot {
  return Boolean(previous && previous.windows.length > 0);
}

function buildUnsupportedProviderSnapshot(context: QuotaProbeContext): LiveQuotaProbeSnapshot {
  return {
    provider: context.provider,
    status: 'unavailable',
    planLabel: String(context.provider),
    windows: [],
    errorCode: 'UNSUPPORTED_PROVIDER',
    errorDetail: `Quota probe is not registered for provider: ${context.provider}`,
    fetchedAtMs: context.nowMs,
    retryAfterMs: null,
  };
}

function resolveRateLimitedPlanLabel(result: LiveQuotaProbeSnapshot, context: QuotaProbeContext): string {
  if (result.planLabel) return result.planLabel;
  return context.previous?.planLabel || DEFAULT_PLAN_LABELS[context.provider];
}

function normalizeRateLimitedResult(result: LiveQuotaProbeSnapshot, context: QuotaProbeContext): LiveQuotaProbeSnapshot {
  const hasOwnWindows = result.windows.length > 0;
  const previous = context.previous;
  return {
    ...result,
    planLabel: resolveRateLimitedPlanLabel(result, context),
    windows: hasOwnWindows ? result.windows : (previous?.windows ?? []),
    fetchedAtMs: hasOwnWindows ? result.fetchedAtMs : (previous?.fetchedAtMs ?? result.fetchedAtMs),
    retryAfterMs: result.retryAfterMs ?? context.nowMs + QUOTA_RATE_LIMIT_BACKOFF_MS,
  };
}

function finalizeProbeResult(result: LiveQuotaProbeSnapshot, context: QuotaProbeContext): LiveQuotaProbeSnapshot {
  if (result.status === 'rate_limited') {
    return normalizeRateLimitedResult(result, context);
  }
  if (isTransientFailure(result) && hasCachedWindows(context.previous)) {
    return toStaleSnapshot(context.previous, result.errorCode, result.errorDetail);
  }
  return result;
}

function finalizeProbeError(error: unknown, context: QuotaProbeContext): LiveQuotaProbeSnapshot {
  const detail = sanitizeErrorDetail(error, `Failed to probe ${context.provider} quota`);
  if (isRateLimitError(error)) {
    return {
      provider: context.provider,
      status: 'rate_limited',
      planLabel: context.previous?.planLabel ?? DEFAULT_PLAN_LABELS[context.provider],
      windows: context.previous?.windows ?? [],
      errorCode: 'HTTP_429',
      errorDetail: detail,
      fetchedAtMs: context.previous?.fetchedAtMs ?? context.nowMs,
      retryAfterMs: context.nowMs + QUOTA_RATE_LIMIT_BACKOFF_MS,
    };
  }
  if (hasCachedWindows(context.previous)) {
    return toStaleSnapshot(context.previous, 'QUOTA_PROBE_ERROR', detail);
  }
  return {
    provider: context.provider,
    status: 'unavailable',
    planLabel: DEFAULT_PLAN_LABELS[context.provider],
    windows: [],
    errorCode: 'QUOTA_PROBE_ERROR',
    errorDetail: detail,
    fetchedAtMs: context.nowMs,
    retryAfterMs: null,
  };
}

@Injectable()
export class QuotaProbeRegistryAdapter extends UsageQuotaProbePort {
  private readonly handlers: Record<LiveQuotaProvider, QuotaProbeHandler> = { ...DEFAULT_PROBE_HANDLERS };

  static createWithProbes(overrides: Partial<Record<LiveQuotaProvider, QuotaProbeHandler>>): QuotaProbeRegistryAdapter {
    const instance = new QuotaProbeRegistryAdapter();
    for (const provider of LIVE_QUOTA_PROVIDERS) {
      const override = overrides[provider];
      if (override) {
        instance.handlers[provider] = override;
      }
    }
    return instance;
  }

  listSupportedProviders(): readonly LiveQuotaProvider[] {
    return LIVE_QUOTA_PROVIDERS;
  }

  async probe(context: QuotaProbeContext): Promise<LiveQuotaProbeSnapshot> {
    if (isCachedSnapshotValid(context) && context.previous) {
      return context.previous;
    }

    const handler = this.handlers[context.provider];
    if (!handler) {
      return buildUnsupportedProviderSnapshot(context);
    }

    try {
      const result = await handler(context);
      return finalizeProbeResult(result, context);
    } catch (error) {
      return finalizeProbeError(error, context);
    }
  }
}
