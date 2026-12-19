import { t as uiText } from '@/client/lilka/i18n';
import styles from '../UsageView.module.css';
import type { UsageBillingCategoryKey, UsageDashboardData, UsageGranularity, UsageOriginFilter } from '../usageFormatters';

export interface UsageFiltersBarProps {
  granularity: UsageGranularity;
  onGranularityChange: (next: UsageGranularity) => void;
  billingCategory: UsageBillingCategoryKey | null;
  onBillingCategoryChange: (next: UsageBillingCategoryKey | null) => void;
  origin: UsageOriginFilter;
  onOriginChange: (next: UsageOriginFilter) => void;
  providerFilter: string | null;
  onProviderFilterChange: (next: string | null) => void;
  availableProviders: UsageDashboardData['availableProviders'];
}

const GRANULARITY_OPTIONS: readonly { value: UsageGranularity; key: string }[] = [
  { value: 'daily', key: 'usage.granularity.daily' },
  { value: 'weekly', key: 'usage.granularity.weekly' },
  { value: 'monthly', key: 'usage.granularity.monthly' },
];

const BILLING_OPTIONS: readonly { value: UsageBillingCategoryKey | null; key: string }[] = [
  { value: null, key: 'usage.billing.all' },
  { value: 'metered' as UsageBillingCategoryKey, key: 'usage.billing.metered' },
  { value: 'subscription' as UsageBillingCategoryKey, key: 'usage.billing.subscription' },
  { value: 'enterprise' as UsageBillingCategoryKey, key: 'usage.billing.enterprise' },
  { value: 'free' as UsageBillingCategoryKey, key: 'usage.billing.free' },
  { value: 'local' as UsageBillingCategoryKey, key: 'usage.billing.local' },
];

const ORIGIN_OPTIONS: readonly { value: UsageOriginFilter; key: string }[] = [
  { value: 'all', key: 'usage.origin.all' },
  { value: 'lilka', key: 'usage.origin.lilka' },
  { value: 'external', key: 'usage.origin.external' },
];

export function UsageFiltersBar({
  granularity,
  onGranularityChange,
  billingCategory,
  onBillingCategoryChange,
  origin,
  onOriginChange,
  providerFilter,
  onProviderFilterChange,
  availableProviders,
}: UsageFiltersBarProps) {
  return (
    <div className={styles.filtersBar}>
      <div className={styles.filtersRow}>
        <fieldset className={styles.rangeGroup} aria-label={uiText('usage.granularity.aria')}>
          {GRANULARITY_OPTIONS.map((option) => {
            const active = granularity === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                className={active ? `${styles.rangeBtn} ${styles.rangeBtnActive}` : styles.rangeBtn}
                onClick={() => onGranularityChange(option.value)}
              >
                {uiText(option.key)}
              </button>
            );
          })}
        </fieldset>

        <span className={styles.filterDivider} aria-hidden="true" />

        <fieldset className={styles.filterGroup} aria-label={uiText('usage.billing.aria')}>
          {BILLING_OPTIONS.map((option) => {
            const active = billingCategory === option.value;
            return (
              <button
                key={option.value ?? 'all'}
                type="button"
                aria-pressed={active}
                className={active ? `${styles.filterPill} ${styles.filterPillActive}` : styles.filterPill}
                onClick={() => onBillingCategoryChange(option.value)}
              >
                {uiText(option.key)}
              </button>
            );
          })}
        </fieldset>

        <span className={styles.filterDivider} aria-hidden="true" />

        <fieldset className={styles.filterGroup} aria-label={uiText('usage.origin.aria')}>
          {ORIGIN_OPTIONS.map((option) => {
            const active = origin === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                className={active ? `${styles.filterPill} ${styles.filterPillActive}` : styles.filterPill}
                onClick={() => onOriginChange(option.value)}
              >
                {uiText(option.key)}
              </button>
            );
          })}
        </fieldset>
      </div>

      {availableProviders.length > 0 ? (
        <div className={styles.filtersRow}>
          <fieldset className={styles.filterGroup} aria-label={uiText('usage.table.provider')}>
            <button
              type="button"
              aria-pressed={providerFilter === null}
              className={providerFilter === null ? `${styles.filterPill} ${styles.filterPillActive}` : styles.filterPill}
              onClick={() => onProviderFilterChange(null)}
            >
              {uiText('usage.billing.all')}
            </button>
            {availableProviders.map((provider) => {
              const active = providerFilter === provider.providerKey;
              return (
                <button
                  key={provider.providerKey}
                  type="button"
                  aria-pressed={active}
                  className={active ? `${styles.filterPill} ${styles.filterPillActive}` : styles.filterPill}
                  onClick={() => onProviderFilterChange(active ? null : provider.providerKey)}
                >
                  {provider.providerName}
                </button>
              );
            })}
          </fieldset>
        </div>
      ) : null}
    </div>
  );
}
