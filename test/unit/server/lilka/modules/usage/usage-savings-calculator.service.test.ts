import { describe, expect, it } from 'bun:test';
import { UsageSavingsCalculatorService } from '@/server/lilka/usage/domain/services/usage-savings-calculator.service';

describe('UsageSavingsCalculatorService', () => {
  const service = new UsageSavingsCalculatorService();

  it('prorates monthly costs across 30-day billing months and actual calendar month lengths', () => {
    expect(service.prorateMonthlyCost(30, 30)).toBe(30);
    expect(service.prorateMonthlyCost(30, 15)).toBe(15);
    expect(service.prorateMonthlyCost(20, 7)).toBeCloseTo(4.6667, 4);
    expect(service.prorateMonthlyCost(0, 30)).toBe(0);
    // Calendar month proration: Oct 31 = 1.0x, Feb 28 = 1.0x, leap Feb 29 = 1.0x
    expect(service.prorateMonthlyCost(20, 31, 31)).toBe(20);
    expect(service.prorateMonthlyCost(20, 28, 28)).toBe(20);
    expect(service.prorateMonthlyCost(20, 29, 29)).toBe(20);
  });

  it('separates personal out-of-pocket savings from company-funded Enterprise seat cost and corporate ROI', () => {
    const summary = service.calculatePeriodSavings({
      rangeDays: 30,
      subscriptions: [
        {
          id: 'sub-claude-pro',
          name: 'Claude Pro',
          providerKey: 'claude',
          planTier: 'subscription',
          monthlyPriceUsd: 20,
          companyFunded: false,
          seatMonthlyCostUsd: null,
          active: true,
        },
        {
          id: 'sub-cursor-ent',
          name: 'Cursor Enterprise',
          providerKey: 'cursor',
          planTier: 'enterprise',
          monthlyPriceUsd: 0,
          companyFunded: true,
          seatMonthlyCostUsd: 40,
          active: true,
        },
        {
          id: 'sub-inactive',
          name: 'Cancelled Plan',
          providerKey: 'kiro',
          planTier: 'subscription',
          monthlyPriceUsd: 100,
          companyFunded: false,
          seatMonthlyCostUsd: null,
          active: false,
        },
      ],
      usageApiEquivBySubscriptionId: new Map([
        ['sub-claude-pro', 120],
        ['sub-cursor-ent', 200],
      ]),
      meteredSpendUsd: 10,
      freeApiEquivUsd: 30,
      totalApiEquivUsd: 360,
    });

    expect(summary.personalSubscriptionPeriodCostUsd).toBe(20);
    expect(summary.meteredSpendUsd).toBe(10);
    expect(summary.totalPersonalOutOfPocketUsd).toBe(30);
    expect(summary.personalSavingsUsd).toBe(330);
    expect(summary.personalRoiMultiplier).toBe(6);
    expect(summary.overallRoiMultiplier).toBe(12);
    expect(summary.corporateSeatPeriodCostUsd).toBe(40);
    expect(summary.corporateNetValueUsd).toBe(160);
    expect(summary.corporateRoiMultiplier).toBe(5);

    const enterpriseRow = summary.bySubscription.find((row) => row.subscriptionId === 'sub-cursor-ent');
    expect(enterpriseRow).toEqual({
      subscriptionId: 'sub-cursor-ent',
      name: 'Cursor Enterprise',
      providerKey: 'cursor',
      planTier: 'enterprise',
      companyFunded: true,
      apiEquivUsd: 200,
      personalPeriodCostUsd: 0,
      personalSavingsUsd: 200,
      personalRoiMultiplier: null,
      corporateSeatPeriodCostUsd: 40,
      corporateNetValueUsd: 160,
      corporateRoiMultiplier: 5,
    });
  });

  it('allocates subscription and corporate seat costs proportionally for scoped project views', () => {
    const summary = service.calculatePeriodSavings({
      rangeDays: 30,
      subscriptions: [
        {
          id: 'sub-claude-pro',
          name: 'Claude Pro',
          providerKey: 'claude',
          planTier: 'subscription',
          monthlyPriceUsd: 20,
          companyFunded: false,
          seatMonthlyCostUsd: null,
          active: true,
        },
        {
          id: 'sub-cursor-ent',
          name: 'Cursor Enterprise',
          providerKey: 'cursor',
          planTier: 'enterprise',
          monthlyPriceUsd: 0,
          companyFunded: true,
          seatMonthlyCostUsd: 40,
          active: true,
        },
      ],
      usageApiEquivBySubscriptionId: new Map([
        ['sub-claude-pro', 60],
        ['sub-cursor-ent', 50],
      ]),
      costAllocationBySubscriptionId: new Map([
        ['sub-claude-pro', 0.5],
        ['sub-cursor-ent', 0.25],
      ]),
      meteredSpendUsd: 0,
      freeApiEquivUsd: 0,
      totalApiEquivUsd: 110,
    });

    expect(summary.personalSubscriptionPeriodCostUsd).toBe(10);
    expect(summary.personalSavingsUsd).toBe(100);
    expect(summary.corporateSeatPeriodCostUsd).toBe(10);
    expect(summary.corporateNetValueUsd).toBe(40);
    expect(summary.corporateRoiMultiplier).toBe(5);
  });

  it('computes configured quota progress statuses (ok, warn, exceeded) across limit types', () => {
    const nowMs = Date.parse('2026-12-17T15:00:00Z');

    const okCard = service.calculateConfiguredQuotaProgress(
      {
        id: 'sub-1',
        name: 'OpenRouter API',
        providerKey: 'openrouter',
        planTier: 'metered',
        companyFunded: false,
        quotaLimitType: 'usd_equiv',
        quotaLimitValue: 50,
        quotaWindow: 'monthly',
        renewalDayOfMonth: 15,
        alertThresholdPct: 80,
      },
      { apiEquivUsd: 25, totalTokens: 1_000_000, providerCredits: 0, requests: 40 },
      nowMs,
      'UTC',
    )!;
    expect(okCard.status).toBe('ok');
    expect(okCard.usedPercent).toBe(50);
    expect(okCard.remainingPercent).toBe(50);
    expect(okCard.unit).toBe('USD');
    expect(okCard.resetsAt).toBe('2027-01-15T00:00:00.000Z');

    const warnCard = service.calculateConfiguredQuotaProgress(
      {
        id: 'sub-2',
        name: 'Kiro Pro',
        providerKey: 'kiro',
        planTier: 'subscription',
        companyFunded: false,
        quotaLimitType: 'credits',
        quotaLimitValue: 1000,
        quotaWindow: 'weekly',
        renewalDayOfMonth: null,
        alertThresholdPct: 80,
      },
      { apiEquivUsd: 35, totalTokens: 500_000, providerCredits: 850, requests: 120 },
      nowMs,
      'UTC',
    )!;
    expect(warnCard.status).toBe('warn');
    expect(warnCard.usedPercent).toBe(85);
    expect(warnCard.remainingPercent).toBe(15);
    expect(warnCard.unit).toBe('credits');
  });

  it('handles exceeded quotas, none limits, and rolling_5h reset timestamps from oldest event in window', () => {
    const nowMs = Date.parse('2026-12-17T15:00:00Z');
    const oldestInWindowMs = Date.parse('2026-12-17T12:30:00Z');

    const exceededCard = service.calculateConfiguredQuotaProgress(
      {
        id: 'sub-3',
        name: 'Copilot Pro',
        providerKey: 'github-copilot',
        planTier: 'subscription',
        companyFunded: false,
        quotaLimitType: 'requests',
        quotaLimitValue: 300,
        quotaWindow: 'daily',
        renewalDayOfMonth: null,
        alertThresholdPct: 80,
      },
      { apiEquivUsd: 10, totalTokens: 200_000, providerCredits: 0, requests: 360 },
      nowMs,
      'UTC',
    )!;
    expect(exceededCard.status).toBe('exceeded');
    expect(exceededCard.usedPercent).toBe(120);
    expect(exceededCard.remainingPercent).toBe(0);
    expect(exceededCard.unit).toBe('requests');

    const rollingCard = service.calculateConfiguredQuotaProgress(
      {
        id: 'sub-rolling',
        name: 'Claude Pro',
        providerKey: 'claude',
        planTier: 'subscription',
        companyFunded: false,
        quotaLimitType: 'tokens',
        quotaLimitValue: 1_000_000,
        quotaWindow: 'rolling_5h',
        renewalDayOfMonth: null,
        alertThresholdPct: 80,
      },
      { apiEquivUsd: 5, totalTokens: 500_000, providerCredits: 0, requests: 10, oldestEventInWindowMs: oldestInWindowMs },
      nowMs,
      'UTC',
    )!;
    expect(rollingCard.resetsAt).toBe('2026-12-17T17:30:00.000Z');

    const noneCard = service.calculateConfiguredQuotaProgress(
      {
        id: 'sub-4',
        name: 'Unlimited Enterprise',
        providerKey: 'claude',
        planTier: 'enterprise',
        companyFunded: true,
        quotaLimitType: 'none',
        quotaLimitValue: null,
        quotaWindow: 'monthly',
        renewalDayOfMonth: null,
        alertThresholdPct: 80,
      },
      { apiEquivUsd: 500, totalTokens: 50_000_000, providerCredits: 0, requests: 1000 },
      nowMs,
      'UTC',
    );
    expect(noneCard).toBeNull();
  });
});
