import { Injectable } from '@nestjs/common';
import type {
  UsageSubscriptionEntity,
  UsageSubscriptionPlanTier,
  UsageSubscriptionQuotaLimitType,
  UsageSubscriptionQuotaWindow,
} from '../entities/usage-subscription.entity';
import { resolveCurrentQuotaWindow } from './usage-time-bucket.helper';

export type SubscriptionSavingsInput = Pick<
  UsageSubscriptionEntity,
  'id' | 'name' | 'providerKey' | 'planTier' | 'monthlyPriceUsd' | 'companyFunded' | 'seatMonthlyCostUsd' | 'active'
>;

export type SubscriptionSavingsRow = {
  subscriptionId: string;
  name: string;
  providerKey: string;
  planTier: UsageSubscriptionPlanTier;
  companyFunded: boolean;
  apiEquivUsd: number;
  personalPeriodCostUsd: number;
  personalSavingsUsd: number;
  personalRoiMultiplier: number | null;
  corporateSeatPeriodCostUsd: number;
  corporateNetValueUsd: number | null;
  corporateRoiMultiplier: number | null;
};

export type PeriodSavingsInput = {
  rangeDays: number;
  billingMonthDays?: number;
  subscriptions: readonly SubscriptionSavingsInput[];
  usageApiEquivBySubscriptionId: ReadonlyMap<string, number>;
  costAllocationBySubscriptionId?: ReadonlyMap<string, number>;
  meteredSpendUsd: number;
  unlinkedSubscriptionApiEquivUsd?: number;
  unlinkedEnterpriseApiEquivUsd?: number;
  freeApiEquivUsd: number;
  totalApiEquivUsd: number;
};

export type PeriodSavingsSummary = {
  rangeDays: number;
  totalApiEquivUsd: number;
  meteredSpendUsd: number;
  personalSubscriptionPeriodCostUsd: number;
  totalPersonalOutOfPocketUsd: number;
  personalSubscriptionApiEquivUsd: number;
  enterpriseApiEquivUsd: number;
  freeApiEquivUsd: number;
  personalSavingsUsd: number;
  personalRoiMultiplier: number | null;
  overallRoiMultiplier: number | null;
  corporateSeatPeriodCostUsd: number;
  corporateNetValueUsd: number | null;
  corporateRoiMultiplier: number | null;
  bySubscription: SubscriptionSavingsRow[];
};

export type ConfiguredQuotaSubscriptionInput = Pick<
  UsageSubscriptionEntity,
  | 'id'
  | 'name'
  | 'providerKey'
  | 'planTier'
  | 'companyFunded'
  | 'quotaLimitType'
  | 'quotaLimitValue'
  | 'quotaWindow'
  | 'renewalDayOfMonth'
  | 'alertThresholdPct'
>;

export type QuotaWindowUsageMetrics = {
  apiEquivUsd: number;
  totalTokens: number;
  providerCredits: number;
  requests: number;
  oldestEventInWindowMs?: number | null;
};

export type ConfiguredQuotaStatus = 'ok' | 'warn' | 'exceeded';

export type ConfiguredQuotaProgress = {
  subscriptionId: string;
  subscriptionName: string;
  providerKey: string;
  planTier: UsageSubscriptionPlanTier;
  companyFunded: boolean;
  quotaLimitType: Exclude<UsageSubscriptionQuotaLimitType, 'none'>;
  quotaWindow: UsageSubscriptionQuotaWindow;
  usedValue: number;
  limitValue: number;
  unit: string;
  usedPercent: number;
  remainingPercent: number;
  alertThresholdPct: number;
  status: ConfiguredQuotaStatus;
  resetsAt: string;
};

const BILLING_MONTH_DAYS = 30;

function roundUsd(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 10_000) / 10_000;
}

function round2(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

function round1(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 10) / 10;
}

function safeAllocationShare(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1;
  return Math.min(1, Math.max(0, value));
}

function resolveQuotaMetric(limitType: Exclude<UsageSubscriptionQuotaLimitType, 'none'>, usage: QuotaWindowUsageMetrics): { usedValue: number; unit: string } {
  switch (limitType) {
    case 'usd_equiv':
      return { usedValue: roundUsd(Math.max(0, usage.apiEquivUsd)), unit: 'USD' };
    case 'tokens':
      return { usedValue: Math.max(0, Math.round(usage.totalTokens)), unit: 'tokens' };
    case 'credits':
      return { usedValue: round2(Math.max(0, usage.providerCredits)), unit: 'credits' };
    case 'requests':
      return { usedValue: Math.max(0, Math.round(usage.requests)), unit: 'requests' };
  }
}

function buildCompanyFundedRow(subscription: SubscriptionSavingsInput, safeEquiv: number, corporateSeatPeriodCostUsd: number): SubscriptionSavingsRow {
  const hasSeatCost = corporateSeatPeriodCostUsd > 0;
  return {
    subscriptionId: subscription.id,
    name: subscription.name,
    providerKey: subscription.providerKey,
    planTier: subscription.planTier,
    companyFunded: true,
    apiEquivUsd: safeEquiv,
    personalPeriodCostUsd: 0,
    personalSavingsUsd: safeEquiv,
    personalRoiMultiplier: null,
    corporateSeatPeriodCostUsd,
    corporateNetValueUsd: hasSeatCost ? roundUsd(safeEquiv - corporateSeatPeriodCostUsd) : null,
    corporateRoiMultiplier: hasSeatCost ? round2(safeEquiv / corporateSeatPeriodCostUsd) : null,
  };
}

function buildPersonalPlanRow(subscription: SubscriptionSavingsInput, safeEquiv: number, personalPeriodCostUsd: number): SubscriptionSavingsRow {
  return {
    subscriptionId: subscription.id,
    name: subscription.name,
    providerKey: subscription.providerKey,
    planTier: subscription.planTier,
    companyFunded: false,
    apiEquivUsd: safeEquiv,
    personalPeriodCostUsd,
    personalSavingsUsd: roundUsd(safeEquiv - personalPeriodCostUsd),
    personalRoiMultiplier: personalPeriodCostUsd > 0 ? round2(safeEquiv / personalPeriodCostUsd) : null,
    corporateSeatPeriodCostUsd: 0,
    corporateNetValueUsd: null,
    corporateRoiMultiplier: null,
  };
}

function buildZeroFeeRow(subscription: SubscriptionSavingsInput, safeEquiv: number): SubscriptionSavingsRow {
  return {
    subscriptionId: subscription.id,
    name: subscription.name,
    providerKey: subscription.providerKey,
    planTier: subscription.planTier,
    companyFunded: false,
    apiEquivUsd: safeEquiv,
    personalPeriodCostUsd: 0,
    personalSavingsUsd: subscription.planTier === 'free' ? safeEquiv : 0,
    personalRoiMultiplier: null,
    corporateSeatPeriodCostUsd: 0,
    corporateNetValueUsd: null,
    corporateRoiMultiplier: null,
  };
}

@Injectable()
export class UsageSavingsCalculatorService {
  prorateMonthlyCost(monthlyUsd: number, rangeDays: number, billingMonthDays = BILLING_MONTH_DAYS): number {
    if (!Number.isFinite(monthlyUsd) || monthlyUsd <= 0) return 0;
    const safeDays = Math.max(1, Number.isFinite(rangeDays) ? rangeDays : 1);
    const divisor = Number.isFinite(billingMonthDays) && billingMonthDays > 0 ? billingMonthDays : BILLING_MONTH_DAYS;
    return roundUsd((monthlyUsd / divisor) * safeDays);
  }

  calculateSubscriptionSavings(
    subscription: SubscriptionSavingsInput,
    apiEquivUsd: number,
    rangeDays: number,
    billingMonthDays = BILLING_MONTH_DAYS,
    allocationShare = 1,
  ): SubscriptionSavingsRow {
    const safeEquiv = roundUsd(Math.max(0, apiEquivUsd));
    const share = safeAllocationShare(allocationShare);

    if (subscription.companyFunded) {
      const seatCost =
        subscription.seatMonthlyCostUsd != null && subscription.seatMonthlyCostUsd > 0
          ? roundUsd(this.prorateMonthlyCost(subscription.seatMonthlyCostUsd, rangeDays, billingMonthDays) * share)
          : 0;
      return buildCompanyFundedRow(subscription, safeEquiv, seatCost);
    }

    if (subscription.planTier === 'subscription' || subscription.planTier === 'enterprise') {
      const personalCost = roundUsd(this.prorateMonthlyCost(subscription.monthlyPriceUsd, rangeDays, billingMonthDays) * share);
      return buildPersonalPlanRow(subscription, safeEquiv, personalCost);
    }

    return buildZeroFeeRow(subscription, safeEquiv);
  }

  calculatePeriodSavings(input: PeriodSavingsInput): PeriodSavingsSummary {
    const safeRangeDays = Math.max(1, Number.isFinite(input.rangeDays) ? input.rangeDays : 1);
    const billingMonthDays = input.billingMonthDays ?? BILLING_MONTH_DAYS;
    const accumulated = this.accumulateSubscriptionRows(input, safeRangeDays, billingMonthDays);

    const meteredSpendUsd = roundUsd(Math.max(0, input.meteredSpendUsd));
    const freeApiEquivUsd = roundUsd(Math.max(0, input.freeApiEquivUsd));
    const totalApiEquivUsd = roundUsd(Math.max(0, input.totalApiEquivUsd));
    const personalSubCost = roundUsd(accumulated.personalSubCost);
    const personalSubEquiv = roundUsd(accumulated.personalSubEquiv);
    const enterpriseEquiv = roundUsd(accumulated.enterpriseEquiv);
    const corporateCost = roundUsd(accumulated.corporateCost);
    const totalOutOfPocket = roundUsd(meteredSpendUsd + personalSubCost);

    return {
      rangeDays: safeRangeDays,
      totalApiEquivUsd,
      meteredSpendUsd,
      personalSubscriptionPeriodCostUsd: personalSubCost,
      totalPersonalOutOfPocketUsd: totalOutOfPocket,
      personalSubscriptionApiEquivUsd: personalSubEquiv,
      enterpriseApiEquivUsd: enterpriseEquiv,
      freeApiEquivUsd,
      personalSavingsUsd: roundUsd(personalSubEquiv - personalSubCost + enterpriseEquiv + freeApiEquivUsd),
      personalRoiMultiplier: personalSubCost > 0 ? round2(personalSubEquiv / personalSubCost) : null,
      overallRoiMultiplier: totalOutOfPocket > 0 ? round2(totalApiEquivUsd / totalOutOfPocket) : null,
      corporateSeatPeriodCostUsd: corporateCost,
      corporateNetValueUsd: corporateCost > 0 ? roundUsd(accumulated.corporateFundedEquiv - corporateCost) : null,
      corporateRoiMultiplier: corporateCost > 0 ? round2(accumulated.corporateFundedEquiv / corporateCost) : null,
      bySubscription: accumulated.bySubscription,
    };
  }

  calculateConfiguredQuotaProgress(
    subscription: ConfiguredQuotaSubscriptionInput,
    windowUsage: QuotaWindowUsageMetrics,
    nowMs = Date.now(),
    tz?: string | null,
  ): ConfiguredQuotaProgress | null {
    if (subscription.quotaLimitType === 'none') return null;
    const limitValue = subscription.quotaLimitValue;
    if (typeof limitValue !== 'number' || !Number.isFinite(limitValue) || limitValue <= 0) return null;

    const { usedValue, unit } = resolveQuotaMetric(subscription.quotaLimitType, windowUsage);
    const usedPercent = round1((usedValue / limitValue) * 100);
    const remainingPercent = Math.max(0, round1(100 - usedPercent));
    const threshold = Number.isFinite(subscription.alertThresholdPct) ? subscription.alertThresholdPct : 80;
    const status: ConfiguredQuotaStatus = usedPercent >= 100 ? 'exceeded' : usedPercent >= threshold ? 'warn' : 'ok';
    const windowBounds = resolveCurrentQuotaWindow(subscription.quotaWindow, subscription.renewalDayOfMonth, nowMs, tz, windowUsage.oldestEventInWindowMs);

    return {
      subscriptionId: subscription.id,
      subscriptionName: subscription.name,
      providerKey: subscription.providerKey,
      planTier: subscription.planTier,
      companyFunded: subscription.companyFunded,
      quotaLimitType: subscription.quotaLimitType,
      quotaWindow: subscription.quotaWindow,
      usedValue,
      limitValue,
      unit,
      usedPercent,
      remainingPercent,
      alertThresholdPct: threshold,
      status,
      resetsAt: windowBounds.resetsAtIso,
    };
  }

  private accumulateSubscriptionRows(input: PeriodSavingsInput, safeRangeDays: number, billingMonthDays: number) {
    const totals = {
      bySubscription: [] as SubscriptionSavingsRow[],
      personalSubCost: 0,
      personalSubEquiv: Math.max(0, input.unlinkedSubscriptionApiEquivUsd ?? 0),
      enterpriseEquiv: Math.max(0, input.unlinkedEnterpriseApiEquivUsd ?? 0),
      corporateCost: 0,
      corporateFundedEquiv: 0,
    };

    for (const sub of input.subscriptions) {
      if (!sub.active) continue;
      const equiv = Math.max(0, input.usageApiEquivBySubscriptionId.get(sub.id) ?? 0);
      const share = safeAllocationShare(input.costAllocationBySubscriptionId?.get(sub.id));
      const row = this.calculateSubscriptionSavings(sub, equiv, safeRangeDays, billingMonthDays, share);
      totals.bySubscription.push(row);
      addRowToAccumulatedTotals(totals, sub.planTier, row);
    }

    totals.bySubscription.sort((left, right) => right.apiEquivUsd - left.apiEquivUsd || left.name.localeCompare(right.name));
    return totals;
  }
}

function addRowToAccumulatedTotals(
  totals: {
    personalSubCost: number;
    personalSubEquiv: number;
    enterpriseEquiv: number;
    corporateCost: number;
    corporateFundedEquiv: number;
  },
  planTier: UsageSubscriptionPlanTier,
  row: SubscriptionSavingsRow,
): void {
  if (row.companyFunded) {
    totals.enterpriseEquiv += row.apiEquivUsd;
    totals.corporateCost += row.corporateSeatPeriodCostUsd;
    if (row.corporateSeatPeriodCostUsd > 0) totals.corporateFundedEquiv += row.apiEquivUsd;
    return;
  }
  if (planTier === 'subscription' || planTier === 'enterprise') {
    totals.personalSubCost += row.personalPeriodCostUsd;
    totals.personalSubEquiv += row.apiEquivUsd;
  }
}
