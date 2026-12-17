import { join } from 'node:path';
import type { LiveQuotaProbeSnapshot, QuotaProbeContext, QuotaWindowSnapshot } from '../../../domain/contracts/usage-quota-probe.port';
import { asRecord, pathExists, readBoundedUtf8, readNonEmptyString, sanitizeErrorDetail } from '../external-collectors/collector-file-utils';

const READINESS_FILENAME = 'free-resource-readiness.json';

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function readFiniteNonNegative(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function buildBoundedFreeRequestsWindow(resourceId: string, limit: number, used: number | null, remaining: number | null): QuotaWindowSnapshot {
  const resolvedUsed = used ?? (remaining !== null ? Math.max(0, limit - remaining) : 0);
  const resolvedRem = remaining ?? Math.max(0, limit - resolvedUsed);
  const usedPct = clampPercent((resolvedUsed / limit) * 100);
  const remPct = clampPercent((resolvedRem / limit) * 100);
  return {
    group: resourceId,
    label: `${resourceId} · Free Daily Requests`,
    shortLabel: 'Free Daily',
    usedPercent: Math.round(usedPct * 10) / 10,
    remainingPercent: Math.round(remPct * 10) / 10,
    usedValue: Math.round(resolvedUsed),
    limitValue: Math.round(limit),
    unit: 'requests',
    resetsAt: null,
  };
}

function buildUnboundedFreeRequestsWindow(resourceId: string, remaining: number): QuotaWindowSnapshot {
  const hasRemaining = remaining > 0;
  return {
    group: resourceId,
    label: `${resourceId} · Free Requests Remaining`,
    shortLabel: 'Free Requests',
    usedPercent: hasRemaining ? 0 : 100,
    remainingPercent: hasRemaining ? 100 : 0,
    usedValue: Math.round(remaining),
    limitValue: null,
    unit: 'requests remaining',
    resetsAt: null,
  };
}

function buildFreeRequestsWindow(resourceId: string, quota: Record<string, unknown>): QuotaWindowSnapshot | null {
  const remaining = readFiniteNonNegative(quota.freeRequestsRemaining);
  const limit = readFiniteNonNegative(quota.freeRequestsLimit);
  const used = readFiniteNonNegative(quota.freeRequestsUsed);

  if (limit !== null && limit > 0 && (remaining !== null || used !== null)) {
    return buildBoundedFreeRequestsWindow(resourceId, limit, used, remaining);
  }
  return remaining !== null ? buildUnboundedFreeRequestsWindow(resourceId, remaining) : null;
}

function buildRemainingCounterWindow(
  resourceId: string,
  remaining: number | null,
  limit: number | null,
  resetsAt: string | null,
  config: { labelSuffix: string; shortLabel: string; unit: string },
): QuotaWindowSnapshot | null {
  if (remaining === null) return null;

  if (limit !== null && limit > 0) {
    const used = Math.max(0, limit - remaining);
    const usedPct = clampPercent((used / limit) * 100);
    const remPct = clampPercent((remaining / limit) * 100);
    return {
      group: resourceId,
      label: `${resourceId} · ${config.labelSuffix}`,
      shortLabel: config.shortLabel,
      usedPercent: Math.round(usedPct * 10) / 10,
      remainingPercent: Math.round(remPct * 10) / 10,
      usedValue: Math.round(used),
      limitValue: Math.round(limit),
      unit: config.unit,
      resetsAt,
    };
  }

  const hasRemaining = remaining > 0;
  return {
    group: resourceId,
    label: `${resourceId} · ${config.labelSuffix}`,
    shortLabel: config.shortLabel,
    usedPercent: hasRemaining ? 0 : 100,
    remainingPercent: hasRemaining ? 100 : 0,
    usedValue: Math.round(remaining),
    limitValue: null,
    unit: `${config.unit} remaining`,
    resetsAt,
  };
}

function buildSpendWindow(resourceId: string, quota: Record<string, unknown>): QuotaWindowSnapshot | null {
  const limit = readFiniteNonNegative(quota.limit);
  if (limit === null || limit <= 0) return null;

  const used = readFiniteNonNegative(quota.used);
  const remaining = readFiniteNonNegative(quota.remaining);
  if (used === null && remaining === null) return null;

  const resolvedUsed = used ?? (remaining !== null ? Math.max(0, limit - remaining) : 0);
  const usedPct = clampPercent((resolvedUsed / limit) * 100);

  return {
    group: resourceId,
    label: `${resourceId} · Spend Limit`,
    shortLabel: 'Spend Limit',
    usedPercent: Math.round(usedPct * 100) / 100,
    remainingPercent: Math.round((100 - usedPct) * 100) / 100,
    usedValue: Math.round(resolvedUsed * 10_000) / 10_000,
    limitValue: Math.round(limit * 10_000) / 10_000,
    unit: 'USD',
    resetsAt: null,
  };
}

function extractReportedModelQuota(item: unknown): { resourceId: string; quota: Record<string, unknown> } | null {
  const report = asRecord(asRecord(item)?.report);
  if (!report || report.kind !== 'model') return null;

  const resourceId = readNonEmptyString(report.resourceId);
  const quota = asRecord(report.quota);
  if (!resourceId || !quota || quota.status !== 'reported') return null;
  return { resourceId, quota };
}

function extractEntryWindows(item: unknown): QuotaWindowSnapshot[] {
  const reported = extractReportedModelQuota(item);
  if (!reported) return [];

  const { resourceId, quota } = reported;
  const candidates: Array<QuotaWindowSnapshot | null> = [
    buildFreeRequestsWindow(resourceId, quota),
    buildRemainingCounterWindow(
      resourceId,
      readFiniteNonNegative(quota.requestsRemaining),
      readFiniteNonNegative(quota.requestsLimit),
      readNonEmptyString(quota.requestsReset),
      { labelSuffix: 'Requests Remaining', shortLabel: 'Requests', unit: 'requests' },
    ),
    buildRemainingCounterWindow(
      resourceId,
      readFiniteNonNegative(quota.tokensRemaining),
      readFiniteNonNegative(quota.tokensLimit),
      readNonEmptyString(quota.tokensReset),
      { labelSuffix: 'Tokens Remaining', shortLabel: 'Tokens', unit: 'tokens' },
    ),
    buildSpendWindow(resourceId, quota),
  ];

  return candidates.filter((window): window is QuotaWindowSnapshot => window !== null);
}

export function parseHttpRateLimitReadiness(payload: unknown): { planLabel: string; windows: QuotaWindowSnapshot[] } {
  if (!Array.isArray(payload)) {
    return { planLabel: 'HTTP Rate Limits', windows: [] };
  }

  const windows: QuotaWindowSnapshot[] = [];
  for (const item of payload) {
    windows.push(...extractEntryWindows(item));
  }
  return { planLabel: 'HTTP Rate Limits', windows };
}

function buildReadinessUnavailable(nowMs: number, planLabel: string, errorCode: string, errorDetail: string): LiveQuotaProbeSnapshot {
  return {
    provider: 'http-ratelimit',
    status: 'unavailable',
    planLabel,
    windows: [],
    errorCode,
    errorDetail,
    fetchedAtMs: nowMs,
    retryAfterMs: null,
  };
}

export async function probeHttpRateLimitQuota(context: QuotaProbeContext): Promise<LiveQuotaProbeSnapshot> {
  const filePath = join(context.lilkaDataDir, READINESS_FILENAME);
  if (!(await pathExists(filePath))) {
    return buildReadinessUnavailable(
      context.nowMs,
      'HTTP Rate Limits',
      'READINESS_FILE_MISSING',
      'No local HTTP rate-limit readiness observations recorded yet',
    );
  }

  try {
    const raw = await readBoundedUtf8(filePath);
    if (raw === null) {
      return buildReadinessUnavailable(
        context.nowMs,
        'HTTP Rate Limits',
        'READINESS_FILE_MISSING',
        'No local HTTP rate-limit readiness observations recorded yet',
      );
    }

    const { planLabel, windows } = parseHttpRateLimitReadiness(JSON.parse(raw));
    if (windows.length === 0) {
      return buildReadinessUnavailable(context.nowMs, planLabel, 'NO_REPORTED_QUOTAS', 'Readiness file contains no reported rate-limit quotas');
    }

    return {
      provider: 'http-ratelimit',
      status: 'ok',
      planLabel,
      windows,
      errorCode: null,
      errorDetail: null,
      fetchedAtMs: context.nowMs,
      retryAfterMs: null,
    };
  } catch (error) {
    return buildReadinessUnavailable(
      context.nowMs,
      'HTTP Rate Limits',
      'HTTP_RATELIMIT_READ_ERROR',
      sanitizeErrorDetail(error, 'Failed to read local rate-limit readiness file'),
    );
  }
}
