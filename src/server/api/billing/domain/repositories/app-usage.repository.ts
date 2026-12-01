export abstract class AppUsageRepository {
  abstract totals(tenantId: string, appId: string, from: Date, to: Date): Promise<{ inputTokens: string; outputTokens: string }>;
}
