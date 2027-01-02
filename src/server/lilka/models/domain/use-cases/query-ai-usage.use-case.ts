import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';

type UsageRow = {
  projectId: string | null;
  projectName: string | null;
  projectLocalFolderPath: string | null;
  providerId: string | null;
  providerName: string | null;
  modelId: string | null;
  modelName: string | null;
  providerKind: string | null;
  billingMode: string | null;
  createdAt: string | Date | null;
  usage: string | Record<string, unknown> | null;
  hookCall: number | boolean;
};

export type QueryAiUsageInput = {
  projectId?: string | null;
  scope?: 'all' | 'project' | 'unassigned';
  rangeDays?: 7 | 30 | 90 | null;
};

export type AiUsageTotals = {
  calls: number;
  unmeasuredCalls: number;
  hookCalls: number;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  cachedInputTokens: number | null;
  reasoningTokens: number | null;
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

export type AiUsageProject = AiUsageTotals & {
  projectId: string | null;
  projectName: string;
  isHome: boolean;
  modelCount: number;
};

export type AiUsageReport = AiUsageTotals & {
  selectedProjectId: string | null;
  scope: 'all' | 'project' | 'unassigned';
  rangeDays: number | null;
  projects: AiUsageProject[];
  providers: AiUsageProvider[];
};

const emptyTotals = (): AiUsageTotals => ({
  calls: 0,
  unmeasuredCalls: 0,
  hookCalls: 0,
  inputTokens: null,
  outputTokens: null,
  totalTokens: null,
  cachedInputTokens: null,
  reasoningTokens: null,
  costUsd: 0,
  localCalls: 0,
  pricedCalls: 0,
  unpricedCalls: 0,
});

const UNASSIGNED_KEY = '__unassigned__';

@Injectable()
export class QueryAiUsageUseCase {
  constructor(private readonly dataSource: DataSource) {}

  async execute(input?: QueryAiUsageInput): Promise<AiUsageReport> {
    const scope: 'all' | 'project' | 'unassigned' = input?.scope ?? (input?.projectId ? 'project' : 'all');
    const selectedProjectId = scope === 'project' ? (input?.projectId ?? null) : null;
    const rangeDays = input?.rangeDays ?? null;

    const params: unknown[] = [];
    const whereClauses = ['(model_call.usage IS NOT NULL OR terminal_event.payload IS NOT NULL)'];
    if (rangeDays && Number.isFinite(rangeDays) && rangeDays > 0) {
      const cutoff = new Date(Date.now() - rangeDays * 24 * 60 * 60 * 1000).toISOString();
      whereClauses.push('model_call.createdAt >= ?');
      params.push(cutoff);
    }

    const rows = (await this.dataSource.query(
      `
      SELECT
        trace.projectId AS projectId,
        project.name AS projectName,
        project.localFolderPath AS projectLocalFolderPath,
        provider.id AS providerId,
        provider.name AS providerName,
        model.id AS modelId,
        model.name AS modelName,
        model_call.providerKind AS providerKind,
        provider.billingMode AS billingMode,
        model_call.createdAt AS createdAt,
        COALESCE(model_call.usage, terminal_event.payload) AS usage,
        CASE WHEN EXISTS (
          SELECT 1 FROM trace_event_entity hook_event
          WHERE hook_event.traceId = model_call.executionId
            AND hook_event.type = 'hook.model-run.started'
        ) THEN 1 ELSE 0 END AS hookCall
      FROM execution_model_call_entity model_call
      LEFT JOIN execution_trace_entity trace ON trace.id = model_call.executionId
      LEFT JOIN project_entity project ON project.id = trace.projectId
      LEFT JOIN model_entity model ON model.id = model_call.modelId
      LEFT JOIN provider_entity provider ON provider.id = model.providerId
      LEFT JOIN trace_event_entity terminal_event
        ON terminal_event.modelCallId = model_call.id
        AND terminal_event.type = 'model.response.completed'
      WHERE ${whereClauses.join(' AND ')}
      ORDER BY model_call.createdAt DESC
    `,
      params,
    )) as UsageRow[];

    const report: AiUsageReport = {
      ...emptyTotals(),
      selectedProjectId,
      scope,
      rangeDays,
      projects: [],
      providers: [],
    };
    const projectMap = new Map<string, { summary: AiUsageProject; distinctModels: Set<string> }>();
    const providers = new Map<string, AiUsageProvider>();
    const models = new Map<string, AiUsageModel>();

    for (const row of rows) {
      const usage = parseUsage(row.usage);
      if (!usage) continue;

      const isHome = Boolean(row.projectLocalFolderPath && isHomeProjectPath(row.projectLocalFolderPath));
      const projectKey = row.projectId ?? UNASSIGNED_KEY;
      const projectName = row.projectName?.trim() || (row.projectId ? `Projeto ${row.projectId.slice(0, 8)}` : 'Lil K-agent');

      const isAcp = row.providerKind === 'acp';
      const acpProviderId = isAcp ? nonEmptyString(usage.acpProviderId) : null;
      const acpProviderName = isAcp ? nonEmptyString(usage.acpProviderName) : null;
      const acpModel = isAcp ? nonEmptyString(usage.acpModel) : null;

      const resolvedProviderId = row.providerId ?? acpProviderId;
      const providerName = row.providerName ?? (isAcp ? (acpProviderName ?? 'ACP') : '—');
      const providerKey = resolvedProviderId ?? (isAcp && acpProviderName ? `kind:acp:${acpProviderName}` : `kind:${row.providerKind ?? 'unknown'}`);
      const resolvedModelId = isAcp ? (acpModel ?? row.modelId) : row.modelId;
      const modelName = row.modelName ?? (isAcp ? (acpModel ?? row.modelId ?? '—') : '—');
      const modelKey = `${providerKey}:${resolvedModelId ?? modelName}`;

      let projectEntry = projectMap.get(projectKey);
      if (!projectEntry) {
        projectEntry = {
          summary: {
            ...emptyTotals(),
            projectId: row.projectId ?? null,
            projectName,
            isHome,
            modelCount: 0,
          },
          distinctModels: new Set<string>(),
        };
        projectMap.set(projectKey, projectEntry);
        report.projects.push(projectEntry.summary);
      }
      projectEntry.distinctModels.add(modelKey);
      projectEntry.summary.modelCount = projectEntry.distinctModels.size;
      addUsage(projectEntry.summary, usage, row.billingMode, Boolean(row.hookCall));

      const matchesSelectedScope =
        scope === 'all' ||
        (scope === 'unassigned' && !row.projectId) ||
        (scope === 'project' && selectedProjectId !== null && row.projectId === selectedProjectId);
      if (!matchesSelectedScope) continue;

      let provider = providers.get(providerKey);
      if (!provider) {
        provider = {
          ...emptyTotals(),
          providerId: resolvedProviderId,
          providerName,
          models: [],
        };
        providers.set(providerKey, provider);
        report.providers.push(provider);
      }

      let model = models.get(modelKey);
      if (!model) {
        model = { ...emptyTotals(), modelId: resolvedModelId, modelName };
        models.set(modelKey, model);
        provider.models.push(model);
      }

      addUsage(report, usage, row.billingMode, Boolean(row.hookCall));
      addUsage(provider, usage, row.billingMode, Boolean(row.hookCall));
      addUsage(model, usage, row.billingMode, Boolean(row.hookCall));
    }

    report.projects.sort(
      (left, right) =>
        (right.costUsd ?? -1) - (left.costUsd ?? -1) ||
        (right.totalTokens ?? 0) - (left.totalTokens ?? 0) ||
        right.calls - left.calls ||
        left.projectName.localeCompare(right.projectName),
    );
    report.providers.sort((left, right) => (right.totalTokens ?? 0) - (left.totalTokens ?? 0) || left.providerName.localeCompare(right.providerName));
    for (const provider of report.providers) {
      provider.models.sort((left, right) => (right.totalTokens ?? 0) - (left.totalTokens ?? 0) || left.modelName.localeCompare(right.modelName));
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
  const inputTokens = observed(usage.inputTokens ?? usage.promptTokens);
  const outputTokens = observed(usage.outputTokens ?? usage.completionTokens);
  target.calls += 1;
  if (hookCall) target.hookCalls += 1;
  const totalTokens = observed(usage.totalTokens) ?? (inputTokens != null && outputTokens != null ? inputTokens + outputTokens : null);
  if (inputTokens == null || outputTokens == null) target.unmeasuredCalls += 1;
  for (const [field, value] of Object.entries({
    inputTokens,
    outputTokens,
    totalTokens,
    cachedInputTokens: observed(usage.cachedInputTokens),
    reasoningTokens: observed(usage.reasoningTokens),
  })) {
    if (value != null) target[field as 'inputTokens'] = (target[field as 'inputTokens'] ?? 0) + value;
  }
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

function observed(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}
