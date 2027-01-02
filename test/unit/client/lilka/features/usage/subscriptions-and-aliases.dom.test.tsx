import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, type ReactElement, useState } from 'react';
import type { UsageSubscriptionItem, UsageSubscriptionPresetItem, UsageSubscriptionSuggestionItem } from '@/client/lilka/features/usage/usageFormatters';

const browser = new Window({ width: 1280, height: 900 });
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  HTMLElement: browser.HTMLElement,
  HTMLInputElement: browser.HTMLInputElement,
  HTMLSelectElement: browser.HTMLSelectElement,
  HTMLTextAreaElement: browser.HTMLTextAreaElement,
  Event: browser.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
});

const SAMPLE_PRESETS: UsageSubscriptionPresetItem[] = [
  {
    id: 'claude-enterprise',
    name: 'Claude Enterprise',
    category: 'enterprise',
    providerKey: 'claude',
    planTier: 'enterprise',
    billingPeriod: 'monthly',
    defaultMonthlyPriceUsd: 0,
    companyFunded: true,
    defaultSeatMonthlyCostUsd: 60,
    defaultQuotaLimitType: 'none',
    defaultQuotaLimitValue: null,
    defaultQuotaWindow: 'monthly',
    defaultExternalSources: ['claude'],
    supportsLiveQuota: false,
    liveQuotaProvider: null,
    description: 'Company-funded Anthropic Claude Enterprise seat',
  },
  {
    id: 'claude-pro',
    name: 'Claude Pro',
    category: 'personal_subscription',
    providerKey: 'claude',
    planTier: 'subscription',
    billingPeriod: 'monthly',
    defaultMonthlyPriceUsd: 20,
    companyFunded: false,
    defaultSeatMonthlyCostUsd: null,
    defaultQuotaLimitType: 'none',
    defaultQuotaLimitValue: null,
    defaultQuotaWindow: 'rolling_5h',
    defaultExternalSources: ['claude'],
    supportsLiveQuota: false,
    liveQuotaProvider: null,
    description: 'Personal Anthropic Claude Pro subscription ($20/mo)',
  },
  {
    id: 'openrouter-api',
    name: 'OpenRouter API Budget',
    category: 'api_budget',
    providerKey: 'openrouter',
    planTier: 'metered',
    billingPeriod: 'monthly',
    defaultMonthlyPriceUsd: 0,
    companyFunded: false,
    defaultSeatMonthlyCostUsd: null,
    defaultQuotaLimitType: 'usd_equiv',
    defaultQuotaLimitValue: 50,
    defaultQuotaWindow: 'monthly',
    defaultExternalSources: [],
    supportsLiveQuota: true,
    liveQuotaProvider: 'openrouter',
    description: 'Pay-as-you-go OpenRouter API budget',
  },
];

const SAMPLE_SUBSCRIPTIONS: UsageSubscriptionItem[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Cursor Enterprise',
    providerKey: 'cursor',
    planTier: 'enterprise',
    presetId: 'cursor-enterprise',
    billingPeriod: 'monthly',
    monthlyPriceUsd: 0,
    companyFunded: true,
    seatMonthlyCostUsd: 40,
    quotaLimitType: 'none',
    quotaLimitValue: null,
    quotaWindow: 'monthly',
    renewalDayOfMonth: null,
    alertThresholdPct: 80,
    linkedProviderId: null,
    linkedAcpProviderId: null,
    externalSources: ['cursor'],
    liveQuotaEnabled: true,
    active: true,
    notes: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'OpenRouter API Budget',
    providerKey: 'openrouter',
    planTier: 'metered',
    presetId: 'openrouter-api',
    billingPeriod: 'monthly',
    monthlyPriceUsd: 0,
    companyFunded: false,
    seatMonthlyCostUsd: null,
    quotaLimitType: 'usd_equiv',
    quotaLimitValue: 75,
    quotaWindow: 'monthly',
    renewalDayOfMonth: 1,
    alertThresholdPct: 80,
    linkedProviderId: 'prov-1',
    linkedAcpProviderId: null,
    externalSources: [],
    liveQuotaEnabled: true,
    active: true,
    notes: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const SAMPLE_SUGGESTIONS: UsageSubscriptionSuggestionItem[] = [
  {
    presetId: 'claude-pro',
    name: 'Claude Pro',
    providerKey: 'claude',
    planTier: 'subscription',
    detectedFrom: 'external_events',
    linkedProviderId: null,
    linkedAcpProviderId: null,
    externalSources: ['claude'],
    reason: 'Detected 42 synced claude usage events',
  },
];

let mockCollectorSettings = {
  id: 'default',
  externalSyncEnabled: true,
  enabledSources: {
    claude: true,
    cursor: true,
    kiro: true,
    antigravity: true,
    codex: true,
    opencode: true,
    kilo: true,
    'gemini-cli': true,
    zed: true,
    'free-auto': true,
  } as Record<string, boolean>,
  liveQuotasEnabled: true,
  enabledQuotaProbes: {
    openrouter: true,
    antigravity: true,
    cursor: true,
    kiro: true,
    'http-ratelimit': true,
  } as Record<string, boolean>,
  timezone: null,
  effectiveTimezone: 'UTC',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const INITIAL_ALIASES_DATA = {
  aliases: [
    {
      pattern: 'kiro:auto',
      targetModelId: 'anthropic/claude-sonnet-4',
      note: 'Custom override',
      isDefault: false,
      updatedAtMs: 1_700_000_000_000,
    },
    {
      pattern: 'opencode:Main',
      targetModelId: 'deepseek/deepseek-chat',
      note: 'OpenCode Main router',
      isDefault: true,
      updatedAtMs: 1_700_000_000_000,
    },
  ],
  unpricedModels: [
    {
      source: 'kilo',
      rawModel: 'custom:router-free',
      requests: 18,
      totalTokens: 125_000,
    },
  ],
  paidModels: [
    {
      modelId: 'anthropic/claude-sonnet-4',
      name: 'Claude Sonnet 4',
      promptPerMillion: 3,
      completionPerMillion: 15,
    },
    {
      modelId: 'deepseek/deepseek-chat',
      name: 'DeepSeek Chat',
      promptPerMillion: 0.27,
      completionPerMillion: 1.1,
    },
  ],
};

let mockAliasesData = { ...INITIAL_ALIASES_DATA };

const upsertSubscriptionMock = mock(async (input: Record<string, unknown>) => ({
  ...SAMPLE_SUBSCRIPTIONS[0],
  ...input,
}));
const deleteSubscriptionMock = mock(async (_input: { id: string }) => ({ success: true }));
const updateCollectorSettingsMock = mock(async (patch: Record<string, unknown>) => {
  mockCollectorSettings = { ...mockCollectorSettings, ...patch };
  return mockCollectorSettings;
});
const setAliasMock = mock(async (input: { pattern: string; targetModelId: string; note?: string | null }) => ({
  alias: {
    pattern: input.pattern,
    targetModelId: input.targetModelId,
    note: input.note ?? null,
    isDefault: false,
    updatedAtMs: Date.now(),
  },
  repricedCount: 14,
}));
const deleteAliasMock = mock(async (_input: { pattern: string }) => ({
  restoredDefault: true,
  repricedCount: 5,
}));
const invalidateMock = mock(async () => {});
const invalidateProvidersMock = mock(async () => {});
let mockCollectorSettingsError = false;

function makeMutation<TArg, TResult>(fn: (arg: TArg) => Promise<TResult>) {
  return {
    useMutation: () => {
      const [isPending, setIsPending] = useState(false);
      return {
        isPending,
        mutateAsync: async (arg: TArg) => {
          setIsPending(true);
          try {
            return await fn(arg);
          } finally {
            setIsPending(false);
          }
        },
      };
    },
  };
}

const trpcUtils = {
  usageRouter: {
    listSubscriptions: { invalidate: invalidateMock },
    getCollectorSettings: { invalidate: invalidateMock },
    listAliases: { invalidate: invalidateMock },
    getDashboard: { invalidate: invalidateMock },
    getQuotas: { invalidate: invalidateMock },
  },
  providerRouter: {
    queryProviders: { invalidate: invalidateProvidersMock },
  },
};

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => trpcUtils,
    usageRouter: {
      listSubscriptions: {
        useQuery: () => ({
          data: {
            subscriptions: SAMPLE_SUBSCRIPTIONS,
            presets: SAMPLE_PRESETS,
            suggestions: SAMPLE_SUGGESTIONS,
          },
          isLoading: false,
          isError: false,
          refetch: async () => {},
        }),
      },
      getCollectorSettings: {
        useQuery: () => ({
          data: mockCollectorSettingsError ? undefined : mockCollectorSettings,
          isLoading: false,
          isError: mockCollectorSettingsError,
          refetch: async () => {},
        }),
      },
      listAliases: {
        useQuery: () => ({
          data: mockAliasesData,
          isLoading: false,
          isError: false,
        }),
      },
      upsertSubscription: makeMutation(upsertSubscriptionMock),
      deleteSubscription: makeMutation(deleteSubscriptionMock),
      updateCollectorSettings: makeMutation(updateCollectorSettingsMock),
      setAlias: makeMutation(setAliasMock),
      deleteAlias: makeMutation(deleteAliasMock),
    },
    providerRouter: {
      queryProviders: {
        useQuery: () => ({
          data: [{ id: 'prov-1', name: 'OpenRouter Main' }],
          isLoading: false,
          isError: false,
        }),
      },
    },
    acpRouter: {
      queryAcpProviders: {
        useQuery: () => ({
          data: [{ id: 'acp-1', name: 'Claude Code ACP' }],
          isLoading: false,
          isError: false,
        }),
      },
    },
  },
}));

const { createRoot } = await import('react-dom/client');
const { setUiLanguage } = await import('@/client/lilka/i18n');
const { SubscriptionEditorDialog } = await import('@/client/lilka/features/usage/components/SubscriptionEditorDialog');
const { ModelAliasesDialog } = await import('@/client/lilka/features/usage/components/ModelAliasesDialog');
const { SubscriptionsManagerView } = await import('@/client/lilka/features/usage/components/SubscriptionsManagerView');
const formatters = await import('@/client/lilka/features/usage/usageFormatters');

let reactRoot: ReturnType<typeof createRoot> | null = null;

async function renderView(element: ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  reactRoot = createRoot(container);
  await act(async () => {
    reactRoot?.render(element);
  });
  return container;
}

async function setInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    const proto = input instanceof browser.HTMLTextAreaElement ? browser.HTMLTextAreaElement.prototype : browser.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new browser.Event('input', { bubbles: true }));
    input.dispatchEvent(new browser.Event('change', { bubbles: true }));
  });
}

async function setSelectValue(select: HTMLSelectElement, value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(browser.HTMLSelectElement.prototype, 'value')?.set;
    setter?.call(select, value);
    select.dispatchEvent(new browser.Event('change', { bubbles: true }));
  });
}

function findButtonByText(text: string): HTMLButtonElement {
  const btn = [...document.querySelectorAll('button')].find((el) => el.textContent?.trim() === text);
  if (!btn) {
    const available = [...document.querySelectorAll('button')].map((el) => el.textContent?.trim());
    throw new Error(`Button "${text}" not found. Available: ${JSON.stringify(available)}`);
  }
  return btn as HTMLButtonElement;
}

function findControlByLabel<T extends HTMLElement>(labelText: string): T {
  const label = [...document.querySelectorAll('label')].find((el) => el.textContent?.includes(labelText));
  if (!label) throw new Error(`Label "${labelText}" not found`);
  const targetId = label.getAttribute('for');
  const control = targetId ? document.getElementById(targetId) : label.querySelector('input, select, textarea');
  if (!control) throw new Error(`Control for label "${labelText}" not found`);
  return control as T;
}

beforeEach(() => {
  setUiLanguage('en');
  upsertSubscriptionMock.mockClear();
  deleteSubscriptionMock.mockClear();
  updateCollectorSettingsMock.mockClear();
  setAliasMock.mockClear();
  deleteAliasMock.mockClear();
  invalidateMock.mockClear();
  invalidateProvidersMock.mockClear();
  mockCollectorSettingsError = false;
  upsertSubscriptionMock.mockImplementation(async (input) => ({ ...SAMPLE_SUBSCRIPTIONS[0], ...input }));
  deleteAliasMock.mockImplementation(async () => ({ restoredDefault: true, repricedCount: 5 }));
  mockCollectorSettings = {
    ...mockCollectorSettings,
    externalSyncEnabled: true,
    liveQuotasEnabled: true,
    enabledSources: { ...mockCollectorSettings.enabledSources, claude: true },
    enabledQuotaProbes: { ...mockCollectorSettings.enabledQuotaProbes, openrouter: true },
  };
  mockAliasesData = {
    ...INITIAL_ALIASES_DATA,
  };
});

afterEach(async () => {
  if (reactRoot) {
    await act(async () => {
      reactRoot?.unmount();
    });
    reactRoot = null;
  }
  document.body.innerHTML = '';
});

describe('SubscriptionEditorDialog', () => {
  it('auto-fills enterprise preset fields, disables personal price at $0, and reveals corporate seat cost', async () => {
    const onClose = mock(() => {});
    const onSaved = mock(() => {});
    await renderView(<SubscriptionEditorDialog open onClose={onClose} editing={null} onSaved={onSaved} />);

    const presetSelect = findControlByLabel<HTMLSelectElement>('Plan preset');
    await setSelectValue(presetSelect, 'claude-enterprise');

    const nameInput = findControlByLabel<HTMLInputElement>('Plan name');
    const providerKeyInput = findControlByLabel<HTMLInputElement>('Provider key');
    const companyCheckbox = findControlByLabel<HTMLInputElement>('Company-funded ($0 out of pocket)');
    const monthlyPriceInput = findControlByLabel<HTMLInputElement>('Monthly price (USD)');
    const seatCostInput = findControlByLabel<HTMLInputElement>('Corporate seat monthly cost');

    expect(nameInput.value).toBe('Claude Enterprise');
    expect(providerKeyInput.value).toBe('claude');
    expect(companyCheckbox.checked).toBe(true);
    expect(monthlyPriceInput.disabled).toBe(true);
    expect(monthlyPriceInput.value).toBe('0');
    expect(seatCostInput.value).toBe('60');

    await setInputValue(seatCostInput, '75');
    await act(async () => {
      findButtonByText('Save plan').click();
    });

    expect(upsertSubscriptionMock).toHaveBeenCalledTimes(1);
    const payload = upsertSubscriptionMock.mock.calls[0]?.[0];
    expect(payload).toMatchObject({
      name: 'Claude Enterprise',
      providerKey: 'claude',
      planTier: 'enterprise',
      presetId: 'claude-enterprise',
      companyFunded: true,
      monthlyPriceUsd: 0,
      seatMonthlyCostUsd: 75,
      externalSources: ['claude'],
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('toggles company-funded on a personal subscription and submits $0 personal price with optional seat cost', async () => {
    const onClose = mock(() => {});
    await renderView(<SubscriptionEditorDialog open onClose={onClose} editing={null} initialPresetId="claude-pro" />);

    const companyCheckbox = findControlByLabel<HTMLInputElement>('Company-funded ($0 out of pocket)');
    const monthlyPriceInput = findControlByLabel<HTMLInputElement>('Monthly price (USD)');
    expect(companyCheckbox.checked).toBe(false);
    expect(monthlyPriceInput.disabled).toBe(false);
    expect(monthlyPriceInput.value).toBe('20');

    await act(async () => {
      companyCheckbox.click();
    });

    const updatedPrice = findControlByLabel<HTMLInputElement>('Monthly price (USD)');
    const seatCostInput = findControlByLabel<HTMLInputElement>('Corporate seat monthly cost');
    expect(updatedPrice.disabled).toBe(true);
    expect(updatedPrice.value).toBe('0');

    await setInputValue(seatCostInput, '45');
    await act(async () => {
      findButtonByText('Save plan').click();
    });

    expect(upsertSubscriptionMock).toHaveBeenCalledTimes(1);
    expect(upsertSubscriptionMock.mock.calls[0]?.[0]).toMatchObject({
      name: 'Claude Pro',
      providerKey: 'claude',
      companyFunded: true,
      monthlyPriceUsd: 0,
      seatMonthlyCostUsd: 45,
    });
  });

  it('submits linked provider with billing sync, linked ACP, and configured quota limits', async () => {
    const onClose = mock(() => {});
    await renderView(<SubscriptionEditorDialog open onClose={onClose} editing={null} initialPresetId="openrouter-api" />);

    const quotaValueInput = findControlByLabel<HTMLInputElement>('Limit value');
    const renewalDayInput = findControlByLabel<HTMLInputElement>('Monthly renewal day');
    const alertPctInput = findControlByLabel<HTMLInputElement>('Visual alert (%)');
    const linkedProviderSelect = findControlByLabel<HTMLSelectElement>('Linked Lilka provider');
    const linkedAcpSelect = findControlByLabel<HTMLSelectElement>('Linked ACP agent');

    await setInputValue(quotaValueInput, '120');
    await setInputValue(renewalDayInput, '15');
    await setInputValue(alertPctInput, '85');
    await setSelectValue(linkedProviderSelect, 'prov-1');
    await setSelectValue(linkedAcpSelect, 'acp-1');

    await act(async () => {
      findButtonByText('Save plan').click();
    });

    expect(upsertSubscriptionMock).toHaveBeenCalledTimes(1);
    expect(upsertSubscriptionMock.mock.calls[0]?.[0]).toMatchObject({
      name: 'OpenRouter API Budget',
      providerKey: 'openrouter',
      planTier: 'metered',
      quotaLimitType: 'usd_equiv',
      quotaLimitValue: 120,
      renewalDayOfMonth: 15,
      alertThresholdPct: 85,
      linkedProviderId: 'prov-1',
      linkedAcpProviderId: 'acp-1',
      syncProviderBillingMode: true,
    });
    expect(invalidateProvidersMock).toHaveBeenCalledTimes(1);
  });

  it('preserves enterprise suggestion funding even when a non-enterprise preset matches', async () => {
    const enterpriseSuggestion: UsageSubscriptionSuggestionItem = {
      presetId: 'claude-pro',
      name: 'Claude Corporate',
      providerKey: 'claude',
      planTier: 'enterprise',
      detectedFrom: 'oauth',
      linkedProviderId: null,
      linkedAcpProviderId: null,
      externalSources: ['claude'],
      reason: 'Detected enterprise OAuth',
    };
    await renderView(<SubscriptionEditorDialog open onClose={() => {}} editing={null} initialSuggestion={enterpriseSuggestion} />);

    expect(findControlByLabel<HTMLSelectElement>('Billing type').value).toBe('enterprise');
    expect(findControlByLabel<HTMLInputElement>('Company-funded ($0 out of pocket)').checked).toBe(true);
    expect(findControlByLabel<HTMLInputElement>('Monthly price (USD)').value).toBe('0');
  });

  it('reconciles dependent fields on planTier change, shows annual equivalent, and validates positive quota limit', async () => {
    await renderView(<SubscriptionEditorDialog open onClose={() => {}} editing={null} initialPresetId="claude-pro" />);

    await setSelectValue(findControlByLabel<HTMLSelectElement>('Billing cycle'), 'annual');
    expect(document.body.textContent).toContain('= $240.00/year');

    const planTierSelect = findControlByLabel<HTMLSelectElement>('Billing type');
    await setSelectValue(planTierSelect, 'enterprise');
    expect(findControlByLabel<HTMLInputElement>('Company-funded ($0 out of pocket)').checked).toBe(true);
    expect(findControlByLabel<HTMLInputElement>('Monthly price (USD)').value).toBe('0');

    await setSelectValue(planTierSelect, 'metered');
    expect(findControlByLabel<HTMLInputElement>('Company-funded ($0 out of pocket)').checked).toBe(false);
    expect(findControlByLabel<HTMLInputElement>('Monthly price (USD)').value).toBe('0');

    await setSelectValue(findControlByLabel<HTMLSelectElement>('Limit type'), 'usd_equiv');
    await setInputValue(findControlByLabel<HTMLInputElement>('Limit value'), '0');
    await act(async () => {
      findButtonByText('Save plan').click();
    });
    expect(upsertSubscriptionMock).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Quota limit value');
  });

  it('shows inline validation error when name or provider key is empty', async () => {
    await renderView(<SubscriptionEditorDialog open onClose={() => {}} editing={null} />);

    await act(async () => {
      findButtonByText('Save plan').click();
    });

    expect(upsertSubscriptionMock).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Plan name and provider key are required');
  });
});

describe('ModelAliasesDialog', () => {
  it('prefills pattern from unpriced models, submits alias, and displays repriced feedback', async () => {
    const onSaved = mock(() => {});
    await renderView(<ModelAliasesDialog open onClose={() => {}} onSaved={onSaved} />);

    expect(document.body.textContent).toContain('custom:router-free');
    await act(async () => {
      findButtonByText('Use').click();
    });

    const patternInput = findControlByLabel<HTMLInputElement>('Model pattern');
    const targetInput = findControlByLabel<HTMLInputElement>('OpenRouter reference model');
    const noteInput = findControlByLabel<HTMLInputElement>('Note (optional)');

    expect(patternInput.value).toBe('custom:router-free');
    await setInputValue(targetInput, 'anthropic/claude-sonnet-4');
    await setInputValue(noteInput, 'Mapped from Kilo free router');

    expect(document.body.textContent).toContain('Claude Sonnet 4');
    expect(document.body.textContent).toContain('$3.00 / $15.00 per 1M');

    await act(async () => {
      findButtonByText('Save alias').click();
    });

    expect(setAliasMock).toHaveBeenCalledTimes(1);
    expect(setAliasMock.mock.calls[0]?.[0]).toEqual({
      pattern: 'custom:router-free',
      targetModelId: 'anthropic/claude-sonnet-4',
      note: 'Mapped from Kilo free router',
    });
    expect(document.body.textContent).toContain('Saved (14 events recalculated)');
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('restores default alias when clicking Remove / Restore on a custom override', async () => {
    const onSaved = mock(() => {});
    await renderView(<ModelAliasesDialog open onClose={() => {}} prefillPattern="prefill:model" onSaved={onSaved} />);

    expect(findControlByLabel<HTMLInputElement>('Model pattern').value).toBe('prefill:model');
    expect(document.body.textContent).toContain('Custom');
    expect(document.body.textContent).toContain('Default');

    await act(async () => {
      findButtonByText('Remove / Restore').click();
    });

    expect(deleteAliasMock).toHaveBeenCalledTimes(1);
    expect(deleteAliasMock.mock.calls[0]?.[0]).toEqual({ pattern: 'kiro:auto' });
    expect(document.body.textContent).toContain('Default restored (5 events recalculated)');
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('prefills existing alias target and note on prefillPattern match and scopes generic unpriced names', async () => {
    mockAliasesData = {
      ...mockAliasesData,
      unpricedModels: [{ source: 'kiro', rawModel: 'auto', requests: 7, totalTokens: 12_000 }],
    };
    await renderView(<ModelAliasesDialog open onClose={() => {}} prefillPattern="kiro:auto" />);

    expect(findControlByLabel<HTMLInputElement>('Model pattern').value).toBe('kiro:auto');
    expect(findControlByLabel<HTMLInputElement>('OpenRouter reference model').value).toBe('anthropic/claude-sonnet-4');
    expect(findControlByLabel<HTMLInputElement>('Note (optional)').value).toBe('Custom override');

    await act(async () => {
      findButtonByText('Clear').click();
    });
    await act(async () => {
      findButtonByText('Use').click();
    });
    expect(findControlByLabel<HTMLInputElement>('Model pattern').value).toBe('kiro:auto');
  });
});

describe('SubscriptionsManagerView', () => {
  it('passes syncProviderBillingMode: false on active toggle and renders error when collector settings fail', async () => {
    mockCollectorSettingsError = true;
    await renderView(<SubscriptionsManagerView onCreateNew={() => {}} onEdit={() => {}} />);

    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Could not load subscriptions.');

    const toggleSwitch = document.querySelector<HTMLButtonElement>('button[role="switch"]');
    expect(toggleSwitch).not.toBeNull();
    await act(async () => {
      toggleSwitch!.click();
    });
    expect(upsertSubscriptionMock).toHaveBeenCalledWith({
      id: SAMPLE_SUBSCRIPTIONS[0]!.id,
      active: false,
      syncProviderBillingMode: false,
    });
  });

  it('separates Active Subscriptions (with quota bars) from collapsed Other providers and saves collector toggles', async () => {
    const onCreateNew = mock(() => {});
    const onEdit = mock(() => {});
    const onChanged = mock(() => {});

    const liveQuotas = [
      {
        provider: 'cursor',
        subscriptionId: SAMPLE_SUBSCRIPTIONS[0]!.id,
        subscriptionName: 'Cursor Enterprise',
        planTier: 'enterprise' as const,
        companyFunded: true,
        status: 'ok' as const,
        planLabel: 'Enterprise Seat',
        windows: [
          {
            group: 'monthly',
            label: 'Fast requests',
            shortLabel: 'fast',
            usedPercent: 86,
            remainingPercent: 14,
            usedValue: 430,
            limitValue: 500,
            unit: 'requests',
            resetsAt: new Date(Date.now() + 3 * 3_600_000).toISOString(),
          },
        ],
        errorCode: null,
        errorDetail: null,
        fetchedAtMs: Date.now() - 120_000,
        retryAfterMs: null,
        projectSharePct: null,
      },
    ];

    const configuredQuotas = [
      {
        subscriptionId: SAMPLE_SUBSCRIPTIONS[1]!.id,
        subscriptionName: 'OpenRouter API Budget',
        providerKey: 'openrouter',
        planTier: 'metered' as const,
        companyFunded: false,
        quotaLimitType: 'usd_equiv' as const,
        quotaWindow: 'monthly' as const,
        usedValue: 25,
        limitValue: 75,
        unit: 'USD',
        usedPercent: 33.3,
        remainingPercent: 66.7,
        alertThresholdPct: 80,
        status: 'ok' as const,
        resetsAt: new Date(Date.now() + 86_400_000).toISOString(),
        projectSharePct: null,
      },
    ];

    await renderView(
      <SubscriptionsManagerView
        liveQuotas={liveQuotas}
        configuredQuotas={configuredQuotas}
        savingsBySubscription={[]}
        onCreateNew={onCreateNew}
        onEdit={onEdit}
        onChanged={onChanged}
      />,
    );

    expect(document.body.textContent).toContain('Active subscriptions');
    expect(document.body.textContent).toContain('Cursor Enterprise');
    expect(document.body.textContent).toContain('Company-funded · $0/mo');
    expect(document.body.textContent).toContain('Seat: $40.00/mo');
    expect(document.body.textContent).toContain('Claude Pro');

    // Progressbars from live + configured quotas are rendered inside Active subscriptions
    const bars = [...document.querySelectorAll('[role="progressbar"]')];
    expect(bars).toHaveLength(2);
    expect(bars[0]!.getAttribute('aria-valuenow')).toBe('86');
    expect(bars[1]!.getAttribute('aria-valuenow')).toBe('33');

    // Collapsible sections start collapsed by default
    const disclosures = [...document.querySelectorAll('details')];
    expect(disclosures.length).toBeGreaterThanOrEqual(1);
    for (const disclosure of disclosures) {
      expect(disclosure.open).toBe(false);
    }

    await act(async () => {
      findButtonByText('Configure').click();
    });
    expect(onCreateNew).toHaveBeenCalledWith('claude-pro', SAMPLE_SUGGESTIONS[0]);

    const claudeCheckbox = findControlByLabel<HTMLInputElement>('Claude Code');
    await act(async () => {
      claudeCheckbox.click();
    });
    expect(updateCollectorSettingsMock).toHaveBeenCalledWith({
      enabledSources: {
        ...mockCollectorSettings.enabledSources,
        claude: false,
      },
    });
    expect(onChanged).toHaveBeenCalled();

    const deleteButtons = [...document.querySelectorAll('button')].filter((el) => el.textContent?.trim() === 'Delete');
    await act(async () => {
      (deleteButtons[0] as HTMLButtonElement).click();
    });
    await act(async () => {
      findButtonByText('Remove plan').click();
    });
    expect(deleteSubscriptionMock).toHaveBeenCalledWith({ id: SAMPLE_SUBSCRIPTIONS[0].id });
  });
});

describe('usageFormatters', () => {
  it('formats USD values, compact tokens, deltas, ROI multipliers, and relative ages', () => {
    setUiLanguage('en');
    expect(formatters.formatUsd(null)).toBe('—');
    expect(formatters.formatUsd(20)).toBe('$20.00');
    expect(formatters.formatUsd(0.0042)).toBe('$0.0042');
    expect(formatters.formatUsd(-12.5)).toBe('-$12.50');
    expect(formatters.formatUsd(42, { signed: true })).toBe('+$42.00');

    expect(formatters.formatCompactTokens(null)).toBe('—');
    expect(formatters.formatCompactTokens(4200)).toBe('4,200');
    expect(formatters.formatCompactTokens(125_000)).toBe('125K');

    expect(formatters.formatDeltaPct(null)).toBeNull();
    expect(formatters.formatDeltaPct(12.34)).toBe('+12.3%');
    expect(formatters.formatDeltaPct(-5.67)).toBe('-5.7%');

    expect(formatters.formatRoiMultiplier(0)).toBeNull();
    expect(formatters.formatRoiMultiplier(3.45)).toBe('3.5x');
    expect(formatters.formatRoiMultiplier(12.4)).toBe('12x');

    const now = 1_750_000_000_000;
    expect(formatters.formatRelativeAge(null, now)).toBe('Never');
    expect(formatters.formatRelativeAge(now - 10_000, now)).toBe('Just now');
    expect(formatters.formatRelativeAge(now - 5 * 60_000, now)).toBe('5m ago');
    expect(formatters.formatRelativeAge(now - 3 * 3_600_000, now)).toBe('3h ago');
    expect(formatters.formatRelativeAge(now - 4 * 86_400_000, now)).toBe('4d ago');

    expect(formatters.formatResetCountdown(new Date(now - 1000).toISOString(), now)).toBe('Resets soon');
    expect(formatters.formatResetCountdown(new Date(now + 25 * 60_000).toISOString(), now)).toBe('Resets in 25m');
    expect(formatters.formatResetCountdown(new Date(now + (2 * 60 + 15) * 60_000).toISOString(), now)).toBe('Resets in 2h 15m');
    expect(formatters.formatResetCountdown(new Date(now + (2 * 24 + 3) * 3_600_000).toISOString(), now)).toBe('Resets in 2d 3h');

    expect(formatters.billingCategoryLabel('enterprise')).toBe('Enterprise');
    expect(formatters.billingCategoryChipTone('enterprise')).toBe('accent');
    expect(formatters.pricingMethodLabel('openrouter_exact')).toBe('OpenRouter exact');
    expect(formatters.formatQuotaMetricValue(50, 'USD')).toBe('$50.00');
    expect(formatters.sourceDisplayName('gemini-cli')).toBe('Gemini CLI');
  });
});
