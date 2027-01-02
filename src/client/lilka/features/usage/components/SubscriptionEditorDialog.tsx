import { type FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Field } from '@/client/lilka/components/molecules/Field';
import { INPUT_CLASS, SELECT_CLASS, TEXTAREA_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { ToggleFilterChip } from '@/client/lilka/components/molecules/ToggleFilterChip';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import {
  formatUsd,
  sourceDisplayName,
  type UsageSubscriptionItem,
  type UsageSubscriptionPresetItem,
  type UsageSubscriptionSuggestionItem,
} from '../usageFormatters';
import styles from './UsageModals.module.css';

export interface SubscriptionEditorDialogProps {
  open: boolean;
  onClose: () => void;
  editing: UsageSubscriptionItem | null;
  initialPresetId?: string | null;
  initialSuggestion?: UsageSubscriptionSuggestionItem | null;
  onSaved?: () => void;
}

type PlanTier = UsageSubscriptionItem['planTier'];
type BillingPeriod = UsageSubscriptionItem['billingPeriod'];
type QuotaLimitType = UsageSubscriptionItem['quotaLimitType'];
type QuotaWindow = UsageSubscriptionItem['quotaWindow'];

interface SubscriptionFormState {
  presetId: string;
  name: string;
  providerKey: string;
  planTier: PlanTier;
  billingPeriod: BillingPeriod;
  monthlyPriceUsd: string;
  companyFunded: boolean;
  seatMonthlyCostUsd: string;
  quotaLimitType: QuotaLimitType;
  quotaLimitValue: string;
  quotaWindow: QuotaWindow;
  renewalDayOfMonth: string;
  alertThresholdPct: string;
  linkedProviderId: string;
  syncProviderBillingMode: boolean;
  linkedAcpProviderId: string;
  linkedOAuthConnectionId: string;
  externalSources: string[];
  liveQuotaEnabled: boolean;
  active: boolean;
  notes: string;
}

interface UpsertSubscriptionPayload {
  id?: string;
  name: string;
  providerKey: string;
  planTier: PlanTier;
  presetId: string | null;
  billingPeriod: BillingPeriod;
  monthlyPriceUsd: number;
  companyFunded: boolean;
  seatMonthlyCostUsd: number | null;
  quotaLimitType: QuotaLimitType;
  quotaLimitValue: number | null;
  quotaWindow: QuotaWindow;
  renewalDayOfMonth: number | null;
  alertThresholdPct: number;
  linkedProviderId: string | null;
  linkedAcpProviderId: string | null;
  linkedOAuthConnectionId: string | null;
  externalSources: string[];
  liveQuotaEnabled: boolean;
  active: boolean;
  notes: string | null;
  syncProviderBillingMode: boolean;
}

type BuildPayloadResult = { ok: true; payload: UpsertSubscriptionPayload } | { ok: false; error: string };

const EXTERNAL_SOURCE_OPTIONS = ['claude', 'cursor', 'kiro', 'antigravity', 'codex', 'opencode', 'kilo', 'gemini-cli', 'zed', 'free-auto'] as const;

const PRESET_OPTGROUPS: readonly { key: 'enterprise' | 'personal' | 'api'; labelKey: string }[] = [
  { key: 'enterprise', labelKey: 'usage.subs.presetGroupEnterprise' },
  { key: 'personal', labelKey: 'usage.subs.presetGroupPersonal' },
  { key: 'api', labelKey: 'usage.subs.presetGroupApi' },
];

function emptyFormState(): SubscriptionFormState {
  return {
    presetId: '',
    name: '',
    providerKey: '',
    planTier: 'subscription',
    billingPeriod: 'monthly',
    monthlyPriceUsd: '20',
    companyFunded: false,
    seatMonthlyCostUsd: '',
    quotaLimitType: 'none',
    quotaLimitValue: '',
    quotaWindow: 'monthly',
    renewalDayOfMonth: '',
    alertThresholdPct: '80',
    linkedProviderId: '',
    syncProviderBillingMode: true,
    linkedAcpProviderId: '',
    linkedOAuthConnectionId: '',
    externalSources: [],
    liveQuotaEnabled: true,
    active: true,
    notes: '',
  };
}

function formStateFromSubscription(sub: UsageSubscriptionItem): SubscriptionFormState {
  return {
    presetId: sub.presetId ?? '',
    name: sub.name,
    providerKey: sub.providerKey,
    planTier: sub.planTier,
    billingPeriod: sub.billingPeriod,
    monthlyPriceUsd: sub.companyFunded ? '0' : String(sub.monthlyPriceUsd),
    companyFunded: sub.companyFunded,
    seatMonthlyCostUsd: sub.seatMonthlyCostUsd != null ? String(sub.seatMonthlyCostUsd) : '',
    quotaLimitType: sub.quotaLimitType,
    quotaLimitValue: sub.quotaLimitValue != null ? String(sub.quotaLimitValue) : '',
    quotaWindow: sub.quotaWindow,
    renewalDayOfMonth: sub.renewalDayOfMonth != null ? String(sub.renewalDayOfMonth) : '',
    alertThresholdPct: String(sub.alertThresholdPct),
    linkedProviderId: sub.linkedProviderId ?? '',
    syncProviderBillingMode: true,
    linkedAcpProviderId: sub.linkedAcpProviderId ?? '',
    linkedOAuthConnectionId: sub.linkedOAuthConnectionId ?? '',
    externalSources: [...sub.externalSources],
    liveQuotaEnabled: sub.liveQuotaEnabled,
    active: sub.active,
    notes: sub.notes ?? '',
  };
}

function applyPresetToState(current: SubscriptionFormState, preset: UsageSubscriptionPresetItem): SubscriptionFormState {
  return {
    ...current,
    presetId: preset.id,
    name: preset.name,
    providerKey: preset.providerKey,
    planTier: preset.planTier,
    billingPeriod: preset.billingPeriod,
    companyFunded: preset.companyFunded,
    monthlyPriceUsd: preset.companyFunded ? '0' : String(preset.defaultMonthlyPriceUsd),
    seatMonthlyCostUsd: preset.defaultSeatMonthlyCostUsd != null ? String(preset.defaultSeatMonthlyCostUsd) : '',
    quotaLimitType: preset.defaultQuotaLimitType,
    quotaLimitValue: preset.defaultQuotaLimitValue != null ? String(preset.defaultQuotaLimitValue) : '',
    quotaWindow: preset.defaultQuotaWindow,
    externalSources: [...preset.defaultExternalSources],
    liveQuotaEnabled: preset.supportsLiveQuota,
  };
}

function findPresetById(presets: readonly UsageSubscriptionPresetItem[], presetId: string | null | undefined): UsageSubscriptionPresetItem | null {
  if (!presetId) return null;
  return presets.find((item) => item.id === presetId) ?? null;
}

function mergeExternalSources(base: readonly string[], extra: readonly string[]): string[] {
  if (base.length === 0) return [...extra];
  return Array.from(new Set([...base, ...extra]));
}

function applySuggestionDefaults(base: SubscriptionFormState, suggestion: UsageSubscriptionSuggestionItem): SubscriptionFormState {
  const isEnterprise = suggestion.planTier === 'enterprise';
  const isZeroPrice = isEnterprise || suggestion.planTier === 'free' || suggestion.planTier === 'metered';
  return {
    ...base,
    name: suggestion.name,
    providerKey: suggestion.providerKey,
    planTier: suggestion.planTier,
    companyFunded: isEnterprise,
    monthlyPriceUsd: isZeroPrice ? '0' : base.monthlyPriceUsd,
  };
}

function applySuggestionLinks(base: SubscriptionFormState, suggestion: UsageSubscriptionSuggestionItem): SubscriptionFormState {
  const enterpriseOverride: Partial<SubscriptionFormState> =
    suggestion.planTier === 'enterprise' ? { planTier: 'enterprise', companyFunded: true, monthlyPriceUsd: '0' } : {};
  return {
    ...base,
    ...enterpriseOverride,
    linkedProviderId: suggestion.linkedProviderId ?? base.linkedProviderId,
    linkedAcpProviderId: suggestion.linkedAcpProviderId ?? base.linkedAcpProviderId,
    linkedOAuthConnectionId: suggestion.linkedOAuthConnectionId ?? base.linkedOAuthConnectionId,
    externalSources: mergeExternalSources(base.externalSources, suggestion.externalSources),
  };
}

function buildInitialFormState(
  editing: UsageSubscriptionItem | null,
  initialPresetId: string | null | undefined,
  initialSuggestion: UsageSubscriptionSuggestionItem | null | undefined,
  presets: readonly UsageSubscriptionPresetItem[],
): SubscriptionFormState {
  if (editing) return formStateFromSubscription(editing);

  const matchedPreset = findPresetById(presets, initialPresetId ?? initialSuggestion?.presetId);
  const base = matchedPreset ? applyPresetToState(emptyFormState(), matchedPreset) : emptyFormState();

  if (!initialSuggestion) return base;
  const withDefaults = matchedPreset ? base : applySuggestionDefaults(base, initialSuggestion);
  return applySuggestionLinks(withDefaults, initialSuggestion);
}

function buildPlanTierPatch(planTier: PlanTier): Partial<SubscriptionFormState> {
  if (planTier === 'enterprise') {
    return { planTier, companyFunded: true, monthlyPriceUsd: '0' };
  }
  if (planTier === 'free' || planTier === 'metered') {
    return { planTier, companyFunded: false, monthlyPriceUsd: '0' };
  }
  return { planTier };
}

function parseOptionalNonNegativeNumber(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) return 'invalid';
  return value;
}

function parseOptionalIntRange(raw: string, min: number, max: number): number | null | 'invalid' {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < min || value > max) return 'invalid';
  return value;
}

function parseRequiredQuotaLimit(limitType: QuotaLimitType, raw: string): number | null | 'invalid' {
  if (limitType === 'none') return null;
  const parsed = parseOptionalNonNegativeNumber(raw);
  if (parsed === 'invalid' || parsed === null || parsed <= 0) return 'invalid';
  return parsed;
}

function parsePricingFields(form: SubscriptionFormState): { error: string } | { monthlyPriceUsd: number; seatMonthlyCostUsd: number | null } {
  const isZeroPrice = form.companyFunded || form.planTier === 'free';
  const parsedMonthlyPrice = isZeroPrice ? 0 : parseOptionalNonNegativeNumber(form.monthlyPriceUsd);
  if (parsedMonthlyPrice === 'invalid') {
    return { error: uiText('usage.subs.editor.validationPrice') };
  }

  const parsedSeatCost = form.companyFunded ? parseOptionalNonNegativeNumber(form.seatMonthlyCostUsd) : null;
  if (parsedSeatCost === 'invalid') {
    return { error: uiText('usage.subs.editor.validationSeatCost') };
  }

  return { monthlyPriceUsd: parsedMonthlyPrice ?? 0, seatMonthlyCostUsd: parsedSeatCost };
}

function parseQuotaFields(
  form: SubscriptionFormState,
): { error: string } | { quotaLimitValue: number | null; renewalDayOfMonth: number | null; alertThresholdPct: number } {
  const parsedQuotaLimit = parseRequiredQuotaLimit(form.quotaLimitType, form.quotaLimitValue);
  if (parsedQuotaLimit === 'invalid') {
    return { error: uiText('usage.subs.editor.validationQuota') };
  }

  const parsedRenewalDay = parseOptionalIntRange(form.renewalDayOfMonth, 1, 31);
  if (parsedRenewalDay === 'invalid') {
    return { error: uiText('usage.subs.editor.validationRenewalDay') };
  }

  const parsedAlertThreshold = parseOptionalIntRange(form.alertThresholdPct, 1, 100);
  if (parsedAlertThreshold === 'invalid') {
    return { error: uiText('usage.subs.editor.validationAlertPct') };
  }

  return {
    quotaLimitValue: parsedQuotaLimit,
    renewalDayOfMonth: parsedRenewalDay,
    alertThresholdPct: parsedAlertThreshold ?? 80,
  };
}

function assembleUpsertPayload(
  form: SubscriptionFormState,
  editingId: string | undefined,
  pricing: { monthlyPriceUsd: number; seatMonthlyCostUsd: number | null },
  quotas: { quotaLimitValue: number | null; renewalDayOfMonth: number | null; alertThresholdPct: number },
): UpsertSubscriptionPayload {
  const linkedProviderId = form.linkedProviderId || null;
  return {
    ...(editingId ? { id: editingId } : {}),
    name: form.name.trim(),
    providerKey: form.providerKey.trim(),
    planTier: form.planTier,
    presetId: form.presetId || null,
    billingPeriod: form.billingPeriod,
    monthlyPriceUsd: pricing.monthlyPriceUsd,
    companyFunded: form.companyFunded,
    seatMonthlyCostUsd: pricing.seatMonthlyCostUsd,
    quotaLimitType: form.quotaLimitType,
    quotaLimitValue: quotas.quotaLimitValue,
    quotaWindow: form.quotaWindow,
    renewalDayOfMonth: quotas.renewalDayOfMonth,
    alertThresholdPct: quotas.alertThresholdPct,
    linkedProviderId,
    linkedAcpProviderId: form.linkedAcpProviderId || null,
    linkedOAuthConnectionId: form.linkedOAuthConnectionId || null,
    externalSources: form.externalSources,
    liveQuotaEnabled: form.liveQuotaEnabled,
    active: form.active,
    notes: form.notes.trim() || null,
    syncProviderBillingMode: Boolean(linkedProviderId) && form.syncProviderBillingMode,
  };
}

function buildUpsertPayload(form: SubscriptionFormState, editing: UsageSubscriptionItem | null): BuildPayloadResult {
  if (!form.name.trim() || !form.providerKey.trim()) {
    return { ok: false, error: uiText('usage.subs.editor.validationRequired') };
  }

  const pricing = parsePricingFields(form);
  if ('error' in pricing) return { ok: false, error: pricing.error };

  const quotas = parseQuotaFields(form);
  if ('error' in quotas) return { ok: false, error: quotas.error };

  return { ok: true, payload: assembleUpsertPayload(form, editing?.id, pricing, quotas) };
}

function formatSubmitError(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return uiText('usage.subs.actionFailed');
}

function buildAnnualPriceHint(billingPeriod: BillingPeriod, monthlyPriceUsd: string): string | undefined {
  if (billingPeriod !== 'annual') return undefined;
  const parsed = parseOptionalNonNegativeNumber(monthlyPriceUsd);
  const annualTotal = parsed === 'invalid' || parsed === null ? 0 : parsed * 12;
  return `Monthly equivalent (= ${formatUsd(annualTotal)}/year)`;
}

function IdentitySection({
  idPrefix,
  form,
  groupedPresets,
  onPresetChange,
  onChange,
}: {
  idPrefix: string;
  form: SubscriptionFormState;
  groupedPresets: Record<'enterprise' | 'personal' | 'api', readonly UsageSubscriptionPresetItem[]>;
  onPresetChange: (presetId: string) => void;
  onChange: (patch: Partial<SubscriptionFormState>) => void;
}) {
  return (
    <div className={styles.formSection}>
      <Field label={uiText('usage.subs.editor.presetLabel')} htmlFor={`${idPrefix}-preset`} hint={uiText('usage.subs.editor.presetHint')}>
        <select id={`${idPrefix}-preset`} className={SELECT_CLASS} value={form.presetId} onChange={(event) => onPresetChange(event.target.value)}>
          <option value="">{uiText('usage.subs.editor.presetCustom')}</option>
          {PRESET_OPTGROUPS.map(({ key, labelKey }) => {
            const items = groupedPresets[key];
            if (items.length === 0) return null;
            return (
              <optgroup key={key} label={uiText(labelKey)}>
                {items.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name}
                  </option>
                ))}
              </optgroup>
            );
          })}
        </select>
      </Field>

      <div className={styles.formGrid}>
        <Field label={uiText('usage.subs.editor.nameLabel')} htmlFor={`${idPrefix}-name`}>
          <input
            id={`${idPrefix}-name`}
            type="text"
            maxLength={120}
            placeholder={uiText('usage.subs.editor.namePlaceholder')}
            className={INPUT_CLASS}
            value={form.name}
            onChange={(event) => onChange({ name: event.target.value })}
          />
        </Field>

        <Field label={uiText('usage.subs.editor.planTierLabel')} htmlFor={`${idPrefix}-plan-tier`}>
          <select
            id={`${idPrefix}-plan-tier`}
            className={SELECT_CLASS}
            value={form.planTier}
            onChange={(event) => onChange(buildPlanTierPatch(event.target.value as PlanTier))}
          >
            <option value="enterprise">{uiText('usage.billing.enterprise')}</option>
            <option value="subscription">{uiText('usage.billing.subscription')}</option>
            <option value="metered">{uiText('usage.billing.metered')}</option>
            <option value="free">{uiText('usage.billing.free')}</option>
          </select>
        </Field>
      </div>

      <Field label={uiText('usage.subs.editor.providerKeyLabel')} htmlFor={`${idPrefix}-provider-key`} hint={uiText('usage.subs.editor.providerKeyHint')}>
        <input
          id={`${idPrefix}-provider-key`}
          type="text"
          maxLength={80}
          placeholder="claude, cursor, openai, openrouter..."
          className={INPUT_CLASS}
          value={form.providerKey}
          onChange={(event) => onChange({ providerKey: event.target.value })}
        />
      </Field>
    </div>
  );
}

function PricingSection({
  idPrefix,
  form,
  onChange,
}: {
  idPrefix: string;
  form: SubscriptionFormState;
  onChange: (patch: Partial<SubscriptionFormState>) => void;
}) {
  const isFree = form.planTier === 'free';
  const annualPriceHint = buildAnnualPriceHint(form.billingPeriod, form.monthlyPriceUsd);

  return (
    <div className={styles.formSection}>
      <div className={styles.formSectionTitle}>{uiText('usage.subs.editor.sectionPricing')}</div>

      <div className={form.companyFunded ? styles.fundingBox : undefined}>
        <label className={styles.checkboxRow}>
          <input
            id={`${idPrefix}-company-funded`}
            type="checkbox"
            className={styles.checkbox}
            checked={form.companyFunded}
            onChange={(event) => {
              const checked = event.target.checked;
              const restoredPrice = form.monthlyPriceUsd === '0' && form.planTier === 'subscription' ? '20' : form.monthlyPriceUsd;
              onChange({
                companyFunded: checked,
                monthlyPriceUsd: checked ? '0' : restoredPrice,
              });
            }}
          />
          <span className={styles.checkboxText}>
            <Text as="span" size={12} weight={600}>
              {uiText('usage.subs.editor.companyFundedLabel')}
            </Text>
            <Text as="span" size={11} tone="muted">
              {uiText('usage.subs.editor.companyFundedHint')}
            </Text>
          </span>
        </label>

        {form.companyFunded ? (
          <div className={styles.formGrid}>
            <Field label={uiText('usage.subs.editor.monthlyPriceLabel')} htmlFor={`${idPrefix}-monthly-price`}>
              <input
                id={`${idPrefix}-monthly-price`}
                type="number"
                min="0"
                step="0.01"
                className={INPUT_CLASS}
                value="0"
                disabled
                aria-label={uiText('usage.subs.editor.monthlyPriceLabel')}
              />
            </Field>
            <Field label={uiText('usage.subs.editor.seatCostLabel')} htmlFor={`${idPrefix}-seat-cost`} hint={uiText('usage.subs.editor.seatCostHint')}>
              <input
                id={`${idPrefix}-seat-cost`}
                type="number"
                min="0"
                step="0.01"
                placeholder="60"
                className={INPUT_CLASS}
                value={form.seatMonthlyCostUsd}
                onChange={(event) => onChange({ seatMonthlyCostUsd: event.target.value })}
              />
            </Field>
          </div>
        ) : !isFree ? (
          <div className={styles.formGrid}>
            <Field label={uiText('usage.subs.editor.monthlyPriceLabel')} htmlFor={`${idPrefix}-monthly-price`} hint={annualPriceHint}>
              <input
                id={`${idPrefix}-monthly-price`}
                type="number"
                min="0"
                step="0.01"
                placeholder="20"
                className={INPUT_CLASS}
                value={form.monthlyPriceUsd}
                onChange={(event) => onChange({ monthlyPriceUsd: event.target.value })}
              />
            </Field>
            <Field label={uiText('usage.subs.editor.billingPeriodLabel')} htmlFor={`${idPrefix}-billing-period`}>
              <select
                id={`${idPrefix}-billing-period`}
                className={SELECT_CLASS}
                value={form.billingPeriod}
                onChange={(event) => onChange({ billingPeriod: event.target.value as BillingPeriod })}
              >
                <option value="monthly">{uiText('usage.subs.periodMonthly')}</option>
                <option value="annual">{uiText('usage.subs.periodAnnual')}</option>
              </select>
            </Field>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function QuotasSection({
  idPrefix,
  form,
  onChange,
}: {
  idPrefix: string;
  form: SubscriptionFormState;
  onChange: (patch: Partial<SubscriptionFormState>) => void;
}) {
  const hasLimit = form.quotaLimitType !== 'none';
  return (
    <div className={styles.formSection}>
      <div className={styles.formSectionTitle}>{uiText('usage.subs.editor.sectionQuotas')}</div>
      <div className={styles.formGrid}>
        <Field label={uiText('usage.subs.editor.quotaTypeLabel')} htmlFor={`${idPrefix}-quota-type`}>
          <select
            id={`${idPrefix}-quota-type`}
            className={SELECT_CLASS}
            value={form.quotaLimitType}
            onChange={(event) => onChange({ quotaLimitType: event.target.value as QuotaLimitType })}
          >
            <option value="none">{uiText('usage.subs.quotaTypeNone')}</option>
            <option value="usd_equiv">{uiText('usage.subs.quotaTypeUsd')}</option>
            <option value="tokens">{uiText('usage.subs.quotaTypeTokens')}</option>
            <option value="credits">{uiText('usage.subs.quotaTypeCredits')}</option>
            <option value="requests">{uiText('usage.subs.quotaTypeRequests')}</option>
          </select>
        </Field>

        <Field label={uiText('usage.subs.editor.quotaValueLabel')} htmlFor={`${idPrefix}-quota-value`}>
          <input
            id={`${idPrefix}-quota-value`}
            type="number"
            min="0"
            step="any"
            placeholder={hasLimit ? '100' : '—'}
            className={INPUT_CLASS}
            disabled={!hasLimit}
            value={hasLimit ? form.quotaLimitValue : ''}
            onChange={(event) => onChange({ quotaLimitValue: event.target.value })}
          />
        </Field>

        <Field label={uiText('usage.subs.editor.quotaWindowLabel')} htmlFor={`${idPrefix}-quota-window`}>
          <select
            id={`${idPrefix}-quota-window`}
            className={SELECT_CLASS}
            disabled={!hasLimit}
            value={form.quotaWindow}
            onChange={(event) => onChange({ quotaWindow: event.target.value as QuotaWindow })}
          >
            <option value="daily">{uiText('usage.subs.windowDaily')}</option>
            <option value="weekly">{uiText('usage.subs.windowWeekly')}</option>
            <option value="monthly">{uiText('usage.subs.windowMonthly')}</option>
            <option value="rolling_5h">{uiText('usage.subs.windowRolling5h')}</option>
          </select>
        </Field>

        <Field label={uiText('usage.subs.editor.renewalDayLabel')} htmlFor={`${idPrefix}-renewal-day`}>
          <input
            id={`${idPrefix}-renewal-day`}
            type="number"
            min="1"
            max="31"
            step="1"
            placeholder="1"
            className={INPUT_CLASS}
            value={form.renewalDayOfMonth}
            onChange={(event) => onChange({ renewalDayOfMonth: event.target.value })}
          />
        </Field>

        <Field label={uiText('usage.subs.editor.alertThresholdLabel')} htmlFor={`${idPrefix}-alert-pct`}>
          <input
            id={`${idPrefix}-alert-pct`}
            type="number"
            min="1"
            max="100"
            step="1"
            className={INPUT_CLASS}
            value={form.alertThresholdPct}
            onChange={(event) => onChange({ alertThresholdPct: event.target.value })}
          />
        </Field>
      </div>
    </div>
  );
}

function LinksSection({
  idPrefix,
  form,
  providers,
  acps,
  oauthConnections,
  onChange,
  onToggleSource,
}: {
  idPrefix: string;
  form: SubscriptionFormState;
  providers: readonly { id: string; name: string }[];
  acps: readonly { id: string; name: string }[];
  oauthConnections: readonly { id: string; name: string }[];
  onChange: (patch: Partial<SubscriptionFormState>) => void;
  onToggleSource: (source: string) => void;
}) {
  return (
    <div className={styles.formSection}>
      <div className={styles.formSectionTitle}>{uiText('usage.subs.editor.sectionLinks')}</div>
      <div className={styles.formGrid}>
        <Field label={uiText('usage.subs.editor.linkedProviderLabel')} htmlFor={`${idPrefix}-linked-provider`}>
          <select
            id={`${idPrefix}-linked-provider`}
            className={SELECT_CLASS}
            value={form.linkedProviderId}
            onChange={(event) => onChange({ linkedProviderId: event.target.value })}
          >
            <option value="">{uiText('usage.subs.editor.noneOption')}</option>
            {providers.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.name}
              </option>
            ))}
          </select>
        </Field>

        <Field label={uiText('usage.subs.editor.linkedAcpLabel')} htmlFor={`${idPrefix}-linked-acp`}>
          <select
            id={`${idPrefix}-linked-acp`}
            className={SELECT_CLASS}
            value={form.linkedAcpProviderId}
            onChange={(event) => onChange({ linkedAcpProviderId: event.target.value })}
          >
            <option value="">{uiText('usage.subs.editor.noneOption')}</option>
            {acps.map((acp) => (
              <option key={acp.id} value={acp.id}>
                {acp.name}
              </option>
            ))}
          </select>
        </Field>

        <Field label={uiText('usage.subs.editor.linkedOAuthLabel')} htmlFor={`${idPrefix}-linked-oauth`}>
          <select
            id={`${idPrefix}-linked-oauth`}
            className={SELECT_CLASS}
            value={form.linkedOAuthConnectionId}
            onChange={(event) => onChange({ linkedOAuthConnectionId: event.target.value })}
          >
            <option value="">{uiText('usage.subs.editor.noneOption')}</option>
            {oauthConnections.map((conn) => (
              <option key={conn.id} value={conn.id}>
                {conn.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <label className={form.linkedProviderId ? styles.checkboxRow : `${styles.checkboxRow} ${styles.checkboxRowDisabled}`}>
        <input
          id={`${idPrefix}-sync-billing`}
          type="checkbox"
          className={styles.checkbox}
          checked={form.syncProviderBillingMode}
          disabled={!form.linkedProviderId}
          onChange={(event) => onChange({ syncProviderBillingMode: event.target.checked })}
        />
        <span>{uiText('usage.subs.editor.syncProviderBillingLabel')}</span>
      </label>

      <Field label={uiText('usage.subs.editor.externalSourcesLabel')} hint={uiText('usage.subs.editor.externalSourcesHint')}>
        <div className={styles.sourceChips}>
          {EXTERNAL_SOURCE_OPTIONS.map((source) => {
            const active = form.externalSources.includes(source);
            return (
              <ToggleFilterChip key={source} active={active} onClick={() => onToggleSource(source)}>
                {sourceDisplayName(source)}
              </ToggleFilterChip>
            );
          })}
        </div>
      </Field>

      <Stack gap={8}>
        <Toggle
          on={form.liveQuotaEnabled}
          label={uiText('usage.subs.editor.liveQuotaLabel')}
          helpText={uiText('usage.subs.editor.liveQuotaHint')}
          onChange={(next) => onChange({ liveQuotaEnabled: next })}
        />
        <Toggle on={form.active} label={uiText('usage.subs.editor.activeLabel')} onChange={(next) => onChange({ active: next })} />
      </Stack>
    </div>
  );
}

function suggestionResetKey(suggestion: UsageSubscriptionSuggestionItem | null | undefined): string {
  if (!suggestion) return '';
  return `${suggestion.providerKey}|${suggestion.presetId ?? ''}|${suggestion.planTier}`;
}

function buildEditorResetKey(
  open: boolean,
  editingId: string | undefined,
  initialPresetId: string | null | undefined,
  suggestion: UsageSubscriptionSuggestionItem | null | undefined,
): string | null {
  if (!open) return null;
  return `${editingId ?? ''}|${initialPresetId ?? ''}|${suggestionResetKey(suggestion)}`;
}

function useSubscriptionEditorForm({
  open,
  editing,
  initialPresetId,
  initialSuggestion,
  presets,
}: {
  open: boolean;
  editing: UsageSubscriptionItem | null;
  initialPresetId?: string | null;
  initialSuggestion?: UsageSubscriptionSuggestionItem | null;
  presets: readonly UsageSubscriptionPresetItem[];
}) {
  const [form, setForm] = useState<SubscriptionFormState>(() => buildInitialFormState(editing, initialPresetId, initialSuggestion, presets));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const dirtyRef = useRef(false);
  const lastResetKeyRef = useRef<string | null>(null);
  const hydratedPresetsRef = useRef(false);

  const resetKey = buildEditorResetKey(open, editing?.id, initialPresetId, initialSuggestion);
  const wantsPresetHydration = !editing && Boolean(initialPresetId || initialSuggestion?.presetId);

  useEffect(() => {
    if (!resetKey) {
      lastResetKeyRef.current = null;
      dirtyRef.current = false;
      hydratedPresetsRef.current = false;
      return;
    }

    if (lastResetKeyRef.current !== resetKey) {
      lastResetKeyRef.current = resetKey;
      dirtyRef.current = false;
      hydratedPresetsRef.current = presets.length > 0;
      setErrorMessage(null);
      setForm(buildInitialFormState(editing, initialPresetId, initialSuggestion, presets));
      return;
    }

    if (!dirtyRef.current && !hydratedPresetsRef.current && wantsPresetHydration && presets.length > 0) {
      hydratedPresetsRef.current = true;
      setForm(buildInitialFormState(null, initialPresetId, initialSuggestion, presets));
    }
  }, [resetKey, editing, initialPresetId, initialSuggestion, presets, wantsPresetHydration]);

  const updateForm = (patch: Partial<SubscriptionFormState>) => {
    dirtyRef.current = true;
    setErrorMessage(null);
    setForm((prev) => ({ ...prev, ...patch }));
  };

  const handlePresetChange = (nextPresetId: string) => {
    dirtyRef.current = true;
    setErrorMessage(null);
    const preset = findPresetById(presets, nextPresetId);
    setForm((prev) => (preset ? applyPresetToState(prev, preset) : { ...prev, presetId: '' }));
  };

  const handleToggleSource = (source: string) => {
    dirtyRef.current = true;
    setForm((prev) => ({
      ...prev,
      externalSources: prev.externalSources.includes(source) ? prev.externalSources.filter((item) => item !== source) : [...prev.externalSources, source],
    }));
  };

  return { form, errorMessage, setErrorMessage, updateForm, handlePresetChange, handleToggleSource };
}

const NOOP_OAUTH_CONNECTIONS_QUERY = () => ({
  data: undefined as
    | undefined
    | Array<{
        id: string;
        displayName: string;
        providerName: string;
        status: string;
        label?: string | null;
        userEmail?: string | null;
        accountId?: string | null;
        isDefault?: boolean;
      }>,
});

export function SubscriptionEditorDialog({ open, onClose, editing, initialPresetId, initialSuggestion, onSaved }: SubscriptionEditorDialogProps) {
  const idPrefix = useId();
  const utils = trpc.useUtils();
  const subsQuery = trpc.usageRouter.listSubscriptions.useQuery(undefined, { enabled: open });
  const providersQuery = trpc.providerRouter.queryProviders.useQuery(undefined, { enabled: open });
  const acpsQuery = trpc.acpRouter.queryAcpProviders.useQuery(undefined, { enabled: open });
  const useOAuthConnectionsQuery = trpc.oAuthConnectionRouter?.oauthConnections?.useQuery ?? NOOP_OAUTH_CONNECTIONS_QUERY;
  const oauthQuery = useOAuthConnectionsQuery(undefined, { enabled: open });
  const upsertMutation = trpc.usageRouter.upsertSubscription.useMutation();

  const presets = useMemo(() => subsQuery.data?.presets ?? [], [subsQuery.data?.presets]);
  const providers = useMemo(() => providersQuery.data ?? [], [providersQuery.data]);
  const oauthConnections = useMemo(() => {
    const raw = oauthQuery.data ?? [];
    return raw.map((conn) => ({
      id: conn.id,
      name: conn.label?.trim()
        ? `${conn.displayName} · ${conn.label.trim()}`
        : `${conn.displayName} (${conn.userEmail ?? conn.userName ?? conn.id.slice(0, 8)})`,
    }));
  }, [oauthQuery.data]);
  const acps = useMemo(() => {
    const raw = acpsQuery.data ?? [];
    return raw
      .map((item) => ({
        id: typeof item.id === 'string' ? item.id : '',
        name: typeof item.name === 'string' ? item.name : '',
      }))
      .filter((item) => item.id.length > 0 && item.name.length > 0);
  }, [acpsQuery.data]);

  const groupedPresets = useMemo(
    () => ({
      enterprise: presets.filter((item) => item.category === 'enterprise'),
      personal: presets.filter((item) => item.category === 'personal_subscription'),
      api: presets.filter((item) => item.category === 'api_budget'),
    }),
    [presets],
  );

  const editor = useSubscriptionEditorForm({ open, editing, initialPresetId, initialSuggestion, presets });

  const submitForm = async () => {
    const result = buildUpsertPayload(editor.form, editing);
    if (!result.ok) {
      editor.setErrorMessage(result.error);
      return;
    }

    editor.setErrorMessage(null);
    try {
      await upsertMutation.mutateAsync(result.payload);
      const invalidations: Promise<unknown>[] = [
        utils.usageRouter.listSubscriptions.invalidate(),
        utils.usageRouter.getDashboard.invalidate(),
        utils.usageRouter.getQuotas.invalidate(),
      ];
      if (result.payload.syncProviderBillingMode) {
        invalidations.push(utils.providerRouter.queryProviders.invalidate());
      }
      await Promise.all(invalidations);
      onSaved?.();
      onClose();
    } catch (error) {
      editor.setErrorMessage(formatSubmitError(error));
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitForm();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      pending={upsertMutation.isPending}
      title={editing ? uiText('usage.subs.editor.editTitle') : uiText('usage.subs.editor.createTitle')}
      description={uiText('usage.subs.editor.description')}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={upsertMutation.isPending}>
            {uiText('usage.subs.editor.cancel')}
          </Button>
          <Button variant="accent" size="sm" onClick={() => void submitForm()} disabled={upsertMutation.isPending}>
            {upsertMutation.isPending ? uiText('usage.subs.editor.saving') : uiText('usage.subs.editor.save')}
          </Button>
        </>
      }
    >
      <form className={styles.form} onSubmit={handleSubmit}>
        {editor.errorMessage ? (
          <InlineStatus tone="error" compact>
            {editor.errorMessage}
          </InlineStatus>
        ) : null}

        <IdentitySection
          idPrefix={idPrefix}
          form={editor.form}
          groupedPresets={groupedPresets}
          onPresetChange={editor.handlePresetChange}
          onChange={editor.updateForm}
        />

        <PricingSection idPrefix={idPrefix} form={editor.form} onChange={editor.updateForm} />

        <QuotasSection idPrefix={idPrefix} form={editor.form} onChange={editor.updateForm} />

        <LinksSection
          idPrefix={idPrefix}
          form={editor.form}
          providers={providers}
          acps={acps}
          oauthConnections={oauthConnections}
          onChange={editor.updateForm}
          onToggleSource={editor.handleToggleSource}
        />

        <div className={styles.formSection}>
          <Field label={uiText('usage.subs.editor.notesLabel')} htmlFor={`${idPrefix}-notes`}>
            <textarea
              id={`${idPrefix}-notes`}
              rows={2}
              maxLength={2000}
              placeholder={uiText('usage.subs.editor.notesPlaceholder')}
              className={TEXTAREA_CLASS}
              value={editor.form.notes}
              onChange={(event) => editor.updateForm({ notes: event.target.value })}
            />
          </Field>
        </div>
      </form>
    </Dialog>
  );
}
