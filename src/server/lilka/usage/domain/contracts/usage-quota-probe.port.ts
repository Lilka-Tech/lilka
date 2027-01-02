import type { LiveQuotaProvider } from '../enums/usage-source-kind.enum';

export type QuotaWindowSnapshot = {
  group: string;
  label: string;
  shortLabel: string;
  usedPercent: number;
  remainingPercent: number;
  usedValue?: number | null;
  limitValue?: number | null;
  unit?: string | null;
  resetsAt: string | null;
};

export type LiveQuotaProbeSnapshot = {
  provider: LiveQuotaProvider | string;
  status: 'ok' | 'stale' | 'rate_limited' | 'unavailable';
  planLabel: string;
  windows: QuotaWindowSnapshot[];
  errorCode: string | null;
  errorDetail: string | null;
  fetchedAtMs: number;
  retryAfterMs: number | null;
};

export type QuotaProbeContext = {
  provider: LiveQuotaProvider;
  force: boolean;
  nowMs: number;
  homeDir: string;
  lilkaDataDir: string;
  previous: LiveQuotaProbeSnapshot | null;
  openRouterApiKey?: string | null;
  openRouterBaseUrl?: string | null;
};

export abstract class UsageQuotaProbePort {
  abstract listSupportedProviders(): readonly LiveQuotaProvider[];
  abstract probe(context: QuotaProbeContext): Promise<LiveQuotaProbeSnapshot>;
}
