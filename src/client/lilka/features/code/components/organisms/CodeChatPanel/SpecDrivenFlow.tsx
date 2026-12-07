import { Fragment } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';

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
    <div
      style={{
        padding: '10px 12px',
        borderBottom: '1px solid var(--lk-divider)',
        background: 'var(--lk-bg-2)',
      }}
    >
      <Text as="div" tone="muted" style={{ fontSize: 10.5, marginBottom: 6 }}>{uiText('code.agency.flow.647248')}</Text>
      <Inline gap={4} align="center" wrap style={{ fontSize: 10.5 }}>
        {steps.map((step, i) => {
          const palette = COLORS[step.status];
          return (
            <Fragment key={step.name}>
              <div
                style={{
                  padding: '2px 7px',
                  borderRadius: 999,
                  background: palette.bg,
                  color: palette.fg,
                  fontWeight: 600,
                  fontSize: 10.5,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 3,
                }}
              >
                {step.status === 'done' ? (
                  <Icon name="Check" size="sm" style={{ width: 9, height: 9 }} />
                ) : step.status === 'run' ? (
                  <span
                    style={{
                      width: 5,
                      height: 5,
                      borderRadius: 999,
                      background: 'var(--lk-run)',
                      boxShadow: '0 0 0 3px var(--lk-run-soft)',
                      animation: 'lk-pulse 1s ease-in-out infinite',
                    }}
                  />
                ) : step.status === 'error' ? (
                  <Icon name="X" size="sm" style={{ width: 9, height: 9 }} />
                ) : (
                  <span style={{ width: 5, height: 5, borderRadius: 999, background: 'var(--lk-fg-4)' }} />
                )}
                {step.name}
              </div>
              {i < steps.length - 1 && (
                <div
                  style={{
                    width: 8,
                    height: 1,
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
