import type { UsageBillingCategory } from '../enums/usage-billing-category.enum';
import type { UsageSourceKind } from '../enums/usage-source-kind.enum';

export type CollectorWatermark = {
  source: string;
  scope: string;
  mtimeMs: number | null;
  byteOffset: number | null;
  cursorValue: string | null;
};

export type CollectorWatermarkUpdate = {
  scope: string;
  mtimeMs?: number | null;
  byteOffset?: number | null;
  cursorValue?: string | null;
};

export type CollectedExternalUsageEvent = {
  eventKey: string;
  source: UsageSourceKind;
  subProvider: string | null;
  defaultBillingMode: UsageBillingCategory;
  occurredAtMs: number;
  sessionId: string | null;
  cwd: string | null;
  projectName: string | null;
  rawModel: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  cacheWrite1hTokens: number;
  reasoningTokens: number;
  reasoningIncludedInOutput: boolean;
  totalTokens?: number;
  providerCredits?: number | null;
  providerCostUsd?: number | null;
  providerChargedUsd?: number | null;
  tokenAccuracy: 'exact' | 'estimated';
};

export type ExternalCollectorRunContext = {
  source: UsageSourceKind;
  force: boolean;
  nowMs: number;
  homeDir: string;
  getWatermark: (scope: string) => CollectorWatermark | null;
};

export type ExternalCollectorRunResult = {
  source: UsageSourceKind;
  events: CollectedExternalUsageEvent[];
  watermarks: CollectorWatermarkUpdate[];
  filesScanned: number;
  skipped: boolean;
  errorCode?: string | null;
  errorDetail?: string | null;
};

export abstract class UsageExternalCollectorPort {
  abstract listSupportedSources(): UsageSourceKind[];
  abstract detectInstalledSources(homeDir?: string): Promise<UsageSourceKind[]>;
  abstract collect(context: ExternalCollectorRunContext): Promise<ExternalCollectorRunResult>;
}
