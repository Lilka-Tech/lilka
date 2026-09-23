import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

type UsageRow = {
  providerId: string | null;
  providerName: string | null;
  modelId: string | null;
  modelName: string | null;
  providerKind: string | null;
  billingMode: string | null;
  usage: string | Record<string, unknown> | null;
  hookCall: number | boolean;
};

export type AiUsageTotals = {
  calls: number;
  hookCalls: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cachedInputTokens: number;
  reasoningTokens: number;
  costUsd: number | null;
  localCalls: number;
  pricedCalls: number;
  unpricedCalls: number;
};

export type AiUsageModel = AiUsageTotals & {
  modelId: string | null;
  modelName: string;
};

export type AiUsageProvider = AiUsageTotals & {
  providerId: string | null;
  providerName: string;
  models: AiUsageModel[];
};

export type AiUsageReport = AiUsageTotals & {
  providers: AiUsageProvider[];
};

const emptyTotals = (): AiUsageTotals => ({
  calls: 0,
  hookCalls: 0,
  inputTokens: 0,
  outputTokens: 0,
  totalTokens: 0,
  cachedInputTokens: 0,
  reasoningTokens: 0,
  costUsd: 0,
  localCalls: 0,
  pricedCalls: 0,
  unpricedCalls: 0,
});

@Injectable()
export class QueryAiUsageUseCase {
  constructor(private readonly dataSource: DataSource) {}

  async execute(): Promise<AiUsageReport> {
    const rows = (await this.dataSource.query(`
      SELECT
        provider.id AS providerId,
        provider.name AS providerName,
        model.id AS modelId,
        model.name AS modelName,
        model_call.providerKind AS providerKind,
        provider.billingMode AS billingMode,
        COALESCE(model_call.usage, terminal_event.payload) AS usage,
        CASE WHEN EXISTS (
          SELECT 1 FROM trace_event_entity hook_event
          WHERE hook_event.executionId = model_call.executionId
            AND hook_event.type = 'hook.model-run.started'
        ) THEN 1 ELSE 0 END AS hookCall
      FROM execution_model_call_entity model_call
      LEFT JOIN model_entity model ON model.id = model_call.modelId
      LEFT JOIN provider_entity provider ON provider.id = model.providerId
      LEFT JOIN trace_event_entity terminal_event
        ON terminal_event.modelCallId = model_call.id
        AND terminal_event.type = 'model.response.completed'
      WHERE model_call.usage IS NOT NULL OR terminal_event.payload IS NOT NULL
      ORDER BY model_call.createdAt DESC
    `)) as UsageRow[];

    const report: AiUsageReport = { ...emptyTotals(), providers: [] };
    const providers = new Map<string, AiUsageProvider>();
    const models = new Map<string, AiUsageModel>();

    for (const row of rows) {
      const usage = parseUsage(row.usage);
      if (!usage) continue;
      const providerName = row.providerName ?? (row.providerKind === 'acp' ? 'ACP' : 'Provider desconhecido');
      const providerKey = row.providerId ?? `kind:${row.providerKind ?? 'unknown'}`;
      let provider = providers.get(providerKey);
      if (!provider) {
        provider = { ...emptyTotals(), providerId: row.providerId, providerName, models: [] };
        providers.set(providerKey, provider);
        report.providers.push(provider);
      }

      const modelName = row.modelName ?? (row.providerKind === 'acp' && row.modelId ? row.modelId : 'Modelo desconhecido');
      const modelKey = `${providerKey}:${row.modelId ?? modelName}`;
      let model = models.get(modelKey);
      if (!model) {
        model = { ...emptyTotals(), modelId: row.modelId, modelName };
        models.set(modelKey, model);
        provider.models.push(model);
      }

      addUsage(report, usage, row.billingMode, Boolean(row.hookCall));
      addUsage(provider, usage, row.billingMode, Boolean(row.hookCall));
      addUsage(model, usage, row.billingMode, Boolean(row.hookCall));
    }

    report.providers.sort((left, right) => right.totalTokens - left.totalTokens || left.providerName.localeCompare(right.providerName));
    for (const provider of report.providers) {
      provider.models.sort((left, right) => right.totalTokens - left.totalTokens || left.modelName.localeCompare(right.modelName));
    }
    return report;
  }
}

function parseUsage(value: UsageRow['usage']): Record<string, unknown> | null {
  if (!value) return null;
  if (typeof value === 'object') return unwrapUsage(value);
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? unwrapUsage(parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function unwrapUsage(value: Record<string, unknown>): Record<string, unknown> {
  const nested = value.usage;
  return nested && typeof nested === 'object' && !Array.isArray(nested) ? (nested as Record<string, unknown>) : value;
}

function addUsage(target: AiUsageTotals, usage: Record<string, unknown>, billingMode: string | null, hookCall: boolean): void {
  const inputTokens = numberValue(usage.inputTokens ?? usage.promptTokens);
  const outputTokens = numberValue(usage.outputTokens ?? usage.completionTokens);
  target.calls += 1;
  if (hookCall) target.hookCalls += 1;
  target.inputTokens += inputTokens;
  target.outputTokens += outputTokens;
  target.totalTokens += numberValue(usage.totalTokens) || inputTokens + outputTokens;
  target.cachedInputTokens += numberValue(usage.cachedInputTokens);
  target.reasoningTokens += numberValue(usage.reasoningTokens);
  const costStatus = resolveCostStatus(usage, billingMode);
  if (costStatus === 'local') {
    target.localCalls += 1;
  } else if (costStatus === 'calculated') {
    target.pricedCalls += 1;
    if (target.costUsd != null) target.costUsd += numberValue(usage.costUsd);
  } else {
    target.unpricedCalls += 1;
    target.costUsd = null;
  }
}

function resolveCostStatus(usage: Record<string, unknown>, billingMode: string | null): 'local' | 'calculated' | 'unavailable' {
  if (usage.costStatus === 'local' || usage.costStatus === 'calculated' || usage.costStatus === 'unavailable') return usage.costStatus;
  if (billingMode === 'local') return 'local';
  return typeof usage.costUsd === 'number' ? 'calculated' : 'unavailable';
}

function numberValue(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}
