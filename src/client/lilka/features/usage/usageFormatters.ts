import type { inferRouterOutputs } from '@trpc/server';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import type { AppRouter } from '@/client/lilka/trpc/server';

type RouterOutputs = inferRouterOutputs<AppRouter>;

export type UsageDashboardData = RouterOutputs['usageRouter']['getDashboard'];
export type UsageSubscriptionListData = RouterOutputs['usageRouter']['listSubscriptions'];
export type UsageSubscriptionItem = UsageSubscriptionListData['subscriptions'][number];
export type UsageSubscriptionPresetItem = UsageSubscriptionListData['presets'][number];
export type UsageSubscriptionSuggestionItem = UsageSubscriptionListData['suggestions'][number];
export type UsageLiveQuotaCard = UsageDashboardData['quotas']['liveQuotas'][number];
export type UsageConfiguredQuotaCard = UsageDashboardData['quotas']['configuredQuotas'][number];
export type UsageProjectItem = UsageDashboardData['projects'][number];
export type UsageProviderItem = UsageDashboardData['providers'][number];
export type UsageModelItem = UsageDashboardData['models'][number];
export type UsageTimeSeriesItem = UsageDashboardData['series'][number];
export type UsageBillingCategoryKey = UsageProviderItem['billingCategory'];
export type UsageRangePreset = 'today' | '7d' | '30d' | '90d' | 'month' | 'all';
export type UsageGranularity = 'daily' | 'weekly' | 'monthly';
export type UsageOriginFilter = 'all' | 'lilka' | 'external';

export function formatInteger(value: number): string {
  return new Intl.NumberFormat(UI_LOCALE).format(Math.round(value));
}

export function formatCompactTokens(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  if (Math.abs(value) < 10_000) return formatInteger(value);
  return new Intl.NumberFormat(UI_LOCALE, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

export function formatUsd(value: number | null | undefined, options?: { signed?: boolean }): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const formatted = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: abs > 0 && abs < 0.01 ? 4 : 2,
    maximumFractionDigits: abs > 0 && abs < 0.01 ? 4 : 2,
  }).format(abs);
  if (value < 0) return `-${formatted}`;
  if (options?.signed && value > 0) return `+${formatted}`;
  return formatted;
}

export function formatDeltaPct(delta: number | null | undefined): string | null {
  if (delta == null || !Number.isFinite(delta)) return null;
  const sign = delta >= 0 ? '+' : '';
  return `${sign}${delta.toFixed(1)}%`;
}

export function formatRoiMultiplier(multiplier: number | null | undefined): string | null {
  if (multiplier == null || !Number.isFinite(multiplier) || multiplier <= 0) return null;
  return `${multiplier >= 10 ? multiplier.toFixed(0) : multiplier.toFixed(1)}x`;
}

export function formatRelativeAge(timestampMs: number | null | undefined, nowMs = Date.now()): string {
  if (!timestampMs || !Number.isFinite(timestampMs)) return uiText('usage.age.never');
  const diffMin = Math.max(0, Math.floor((nowMs - timestampMs) / 60_000));
  if (diffMin < 1) return uiText('usage.age.justNow');
  if (diffMin < 60) return uiText('usage.age.minutes', { count: diffMin });
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 48) return uiText('usage.age.hours', { count: diffHr });
  return uiText('usage.age.days', { count: Math.floor(diffHr / 24) });
}

export function formatResetCountdown(resetsAt: string | null | undefined, nowMs = Date.now()): string | null {
  if (!resetsAt) return null;
  const targetMs = Date.parse(resetsAt);
  if (!Number.isFinite(targetMs)) return null;
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) return uiText('usage.quota.resetSoon');
  const totalMin = Math.ceil(diffMs / 60_000);
  if (totalMin < 60) return uiText('usage.quota.resetsInMinutes', { count: totalMin });
  const totalHr = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (totalHr < 24) return uiText('usage.quota.resetsInHours', { hours: totalHr, minutes: remMin });
  const days = Math.floor(totalHr / 24);
  const remHr = totalHr % 24;
  return uiText('usage.quota.resetsInDays', { days, hours: remHr });
}

export function billingCategoryLabel(category: UsageBillingCategoryKey | string): string {
  switch (category) {
    case 'metered':
      return uiText('usage.billing.metered');
    case 'subscription':
      return uiText('usage.billing.subscription');
    case 'enterprise':
      return uiText('usage.billing.enterprise');
    case 'free':
      return uiText('usage.billing.free');
    case 'local':
      return uiText('usage.billing.local');
    default:
      return uiText('usage.billing.unknown');
  }
}

export function billingCategoryChipTone(category: UsageBillingCategoryKey | string): 'default' | 'accent' | 'ok' | 'run' | 'err' | 'info' {
  switch (category) {
    case 'enterprise':
      return 'accent';
    case 'subscription':
      return 'info';
    case 'metered':
      return 'run';
    case 'free':
    case 'local':
      return 'ok';
    default:
      return 'default';
  }
}

export function pricingMethodLabel(method: string): string {
  switch (method) {
    case 'configured':
      return uiText('usage.pricing.configured');
    case 'openrouter_exact':
      return uiText('usage.pricing.openrouterExact');
    case 'openrouter_free_to_paid':
      return uiText('usage.pricing.freeToPaid');
    case 'cursor_retail':
      return uiText('usage.pricing.cursorRetail');
    case 'alias_reference':
      return uiText('usage.pricing.aliasReference');
    default:
      return uiText('usage.pricing.unpriced');
  }
}

export function formatQuotaMetricValue(value: number, unit?: string | null): string {
  if (unit === 'USD') return formatUsd(value);
  if (unit === 'tokens') return `${formatCompactTokens(value)} tok`;
  if (unit === 'credits') return `${new Intl.NumberFormat(UI_LOCALE, { maximumFractionDigits: 1 }).format(value)} cr`;
  if (unit === 'requests') return `${formatInteger(value)} req`;
  return unit ? `${new Intl.NumberFormat(UI_LOCALE, { maximumFractionDigits: 1 }).format(value)} ${unit}` : formatCompactTokens(value);
}

export function sourceDisplayName(source: string): string {
  const map: Record<string, string> = {
    lilka: 'Lilka',
    claude: 'Claude Code',
    cursor: 'Cursor',
    kiro: 'Kiro',
    antigravity: 'Antigravity',
    codex: 'Codex',
    opencode: 'OpenCode',
    kilo: 'Kilo',
    'gemini-cli': 'Gemini CLI',
    zed: 'Zed',
    'free-auto': 'Free - Auto',
    'openai-account': 'OpenAI (ChatGPT)',
    'github-copilot-account': 'GitHub Copilot',
    openrouter: 'OpenRouter',
    anthropic: 'Anthropic',
    openai: 'OpenAI',
    google: 'Google',
    bedrock: 'AWS Bedrock',
    'google-vertex': 'Google Vertex',
    azure: 'Azure OpenAI',
  };
  return map[source] ?? source;
}
