import { Fragment } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './SpecDrivenFlow.module.css';

export type SpecStepStatus = 'done' | 'run' | 'queued' | 'error';

export interface SpecStep {
  name: string;
  status: SpecStepStatus;
}

export interface SpecDrivenFlowProps {
  steps: SpecStep[];
}

const COLORS = {
  done: { bg: 'var(--lk-ok-soft)', fg: 'var(--lk-ok)' },
  run: { bg: 'var(--lk-run-soft)', fg: 'var(--lk-run)' },
  queued: { bg: 'var(--lk-bg-3)', fg: 'var(--lk-fg-3)' },
  error: { bg: 'color-mix(in oklab, var(--lk-err) 14%, transparent)', fg: 'var(--lk-err)' },
} as const;

/**
 * SpecDrivenFlow — horizontal chip strip visualising an agency's
 * Spec → Plan → Impl → Tests → Review flow. Mirrors mock
 * `code-mode.jsx:142-160`.
 */
export function SpecDrivenFlow({ steps }: SpecDrivenFlowProps) {
  return (
    <div className={styles.root}>
      <Text as="div" size={10} tone="muted" className={styles.label}>
        {uiText('code.agency.flow.647248')}
      </Text>
      <Inline gap={4} align="center" wrap className={styles.flow}>
        {steps.map((step, i) => {
          const palette = COLORS[step.status];
          return (
            <Fragment key={step.name}>
              <div
                className={styles.chip}
                style={{
                  background: palette.bg,
                  color: palette.fg,
                }}
              >
                {step.status === 'done' ? (
                  <Icon name="Check" size="sm" className={styles.statusIcon} />
                ) : step.status === 'run' ? (
                  <span className={styles.runDot} />
                ) : step.status === 'error' ? (
                  <Icon name="X" size="sm" className={styles.statusIcon} />
                ) : (
                  <span className={styles.queuedDot} />
                )}
                {step.name}
              </div>
              {i < steps.length - 1 && (
                <div
                  className={styles.connector}
                  style={{
                    background: step.status === 'done' ? 'var(--lk-ok)' : step.status === 'error' ? 'var(--lk-err)' : 'var(--lk-border-strong)',
                  }}
                />
              )}
            </Fragment>
          );
        })}
      </Inline>
    </div>
  );
}
