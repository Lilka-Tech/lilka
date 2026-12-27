import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import type { UsageScopeSelection, UsageSyncWarningItem } from '../hooks/useUsageDashboardState';
import styles from '../UsageView.module.css';
import { formatRelativeAge, sourceDisplayName, type UsageRangePreset } from '../usageFormatters';

export interface UsageTopBarProps {
  scope: UsageScopeSelection;
  hasSelectedProject?: boolean;
  onSelectScope: (next: UsageScopeSelection) => void;
  range: UsageRangePreset;
  onSelectRange: (next: UsageRangePreset) => void;
  isSyncPending: boolean;
  retryingSource: string | null;
  latestSyncMs: number | null;
  warnings: readonly UsageSyncWarningItem[];
  onSyncNow: () => void;
  onRetrySource: (source: string) => void;
  onDismissWarning: (source: string, lastSyncAtMs: number) => void;
  onDismissAllWarnings: () => void;
}

const SCOPE_OPTIONS: readonly { value: UsageScopeSelection; key: string }[] = [
  { value: 'global', key: 'usage.scope.global' },
  { value: 'lilka', key: 'usage.scope.lilka' },
  { value: 'other', key: 'usage.scope.other' },
];

const RANGE_OPTIONS: readonly { value: UsageRangePreset; key: string }[] = [
  { value: '7d', key: 'usage.range.compact.7d' },
  { value: '30d', key: 'usage.range.compact.30d' },
  { value: '90d', key: 'usage.range.compact.90d' },
  { value: 'month', key: 'usage.range.compact.month' },
  { value: 'all', key: 'usage.range.compact.all' },
];

function SyncWarningsPopover({
  warnings,
  isSyncPending,
  retryingSource,
  onRetrySource,
  onDismissWarning,
  onDismissAllWarnings,
}: {
  warnings: readonly UsageSyncWarningItem[];
  isSyncPending: boolean;
  retryingSource: string | null;
  onRetrySource: (source: string) => void;
  onDismissWarning: (source: string, lastSyncAtMs: number) => void;
  onDismissAllWarnings: () => void;
}) {
  const [open, setOpen] = useState(false);
  const popoverId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (warnings.length === 0 && open) {
      setOpen(false);
    }
  }, [warnings.length, open]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (warnings.length === 0) return null;

  return (
    <div ref={wrapRef} className={styles.warningPopoverWrap}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.warningTrigger}
        aria-expanded={open}
        aria-controls={popoverId}
        aria-haspopup="dialog"
        onClick={() => setOpen((prev) => !prev)}
      >
        <Icon name="TriangleAlert" size="sm" aria-hidden="true" />
        <span>{uiText('usage.sync.warningsCount', { count: warnings.length })}</span>
      </button>

      {open ? (
        <div id={popoverId} role="dialog" aria-label={uiText('usage.sync.warningsTitle')} className={styles.warningPopover}>
          <div className={styles.warningPopoverHeader}>
            <span className={styles.warningPopoverTitle}>{uiText('usage.sync.warningsTitle')}</span>
            {warnings.length > 1 ? (
              <button
                type="button"
                className={styles.warningTextAction}
                onClick={() => {
                  onDismissAllWarnings();
                  setOpen(false);
                }}
              >
                {uiText('usage.sync.dismissAll')}
              </button>
            ) : null}
          </div>

          <ul className={styles.warningList}>
            {warnings.map((run) => {
              const isRetryingThis = isSyncPending && retryingSource === run.source;
              const detail = run.errorDetail ?? run.errorCode ?? uiText('usage.sync.unknownError');
              return (
                <li key={`${run.source}:${run.lastSyncAtMs}`} className={styles.warningItem}>
                  <div className={styles.warningItemMeta}>
                    <div className={styles.warningItemHeader}>
                      <span className={styles.warningItemSource}>{sourceDisplayName(run.source)}</span>
                      <span className={styles.warningItemAge}>{formatRelativeAge(run.lastSyncAtMs)}</span>
                    </div>
                    <p className={styles.warningItemDetail}>{detail}</p>
                  </div>
                  <div className={styles.warningItemActions}>
                    <Button size="sm" variant="default" disabled={isSyncPending} onClick={() => onRetrySource(run.source)}>
                      {isRetryingThis ? uiText('usage.sync.retrying') : uiText('usage.sync.retry')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => onDismissWarning(run.source, run.lastSyncAtMs)}>
                      {uiText('usage.sync.dismiss')}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export function UsageTopBar({
  scope,
  hasSelectedProject = false,
  onSelectScope,
  range,
  onSelectRange,
  isSyncPending,
  retryingSource,
  latestSyncMs,
  warnings,
  onSyncNow,
  onRetrySource,
  onDismissWarning,
  onDismissAllWarnings,
}: UsageTopBarProps) {
  const syncTooltip = latestSyncMs ? uiText('usage.sync.lastSynced', { synced: formatRelativeAge(latestSyncMs) }) : undefined;

  return (
    <div className={styles.topBar}>
      <fieldset className={styles.segmentedGroup} aria-label={uiText('usage.scope.aria')}>
        {SCOPE_OPTIONS.map((option) => {
          const active = !hasSelectedProject && scope === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              className={active ? `${styles.segmentBtn} ${styles.segmentBtnActive}` : styles.segmentBtn}
              onClick={() => onSelectScope(option.value)}
            >
              {uiText(option.key)}
            </button>
          );
        })}
      </fieldset>

      <div className={styles.topBarRight}>
        <fieldset className={styles.segmentedGroup} aria-label={uiText('usage.periodAria')}>
          {RANGE_OPTIONS.map((option) => {
            const active = range === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                className={active ? `${styles.segmentBtn} ${styles.segmentBtnActive}` : styles.segmentBtn}
                onClick={() => onSelectRange(option.value)}
              >
                {uiText(option.key)}
              </button>
            );
          })}
        </fieldset>

        <div className={styles.syncGroup}>
          <SyncWarningsPopover
            warnings={warnings}
            isSyncPending={isSyncPending}
            retryingSource={retryingSource}
            onRetrySource={onRetrySource}
            onDismissWarning={onDismissWarning}
            onDismissAllWarnings={onDismissAllWarnings}
          />
          <Button
            size="sm"
            variant="default"
            disabled={isSyncPending}
            title={syncTooltip}
            leftIcon={<Icon name="Refresh" size="sm" className={isSyncPending ? styles.spinIcon : undefined} aria-hidden="true" />}
            onClick={onSyncNow}
          >
            {isSyncPending ? uiText('usage.actions.syncing') : uiText('usage.actions.syncShort')}
          </Button>
        </div>
      </div>
    </div>
  );
}
