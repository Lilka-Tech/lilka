import { useEffect, useState } from 'react';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { Slider } from '@/client/lilka/components/molecules/Slider';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Grid } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import {
  type AgentExplorationConfig,
  EXPLORATION_DOMAINS,
  EXPLORATION_SELECTION_STRATEGIES,
  type ExplorationDomain,
  type ExplorationSelectionStrategy,
} from '@/server/shared/types/decision-exploration';
import styles from './ConfigTab.module.css';

export interface ExplorationControlsSectionProps {
  agentId: string;
  config?: AgentExplorationConfig | null;
  onChange: (next: AgentExplorationConfig) => void;
}

const DOMAIN_LABEL_KEYS: Record<ExplorationDomain, string> = {
  filesystem: 'exploration.controls.domain.filesystem',
  code: 'exploration.controls.domain.code',
  git_review: 'exploration.controls.domain.git_review',
  mcp: 'exploration.controls.domain.mcp',
};

const STRATEGY_LABEL_KEYS: Record<ExplorationSelectionStrategy, string> = {
  choice: 'exploration.controls.strategy.choice',
  hybrid: 'exploration.controls.strategy.hybrid',
  noul_batch: 'exploration.controls.strategy.noul_batch',
  score_batch: 'exploration.controls.strategy.score_batch',
};

function defaultDomains(config?: AgentExplorationConfig | null): ExplorationDomain[] {
  return config?.enabledDomains && config.enabledDomains.length > 0 ? [...config.enabledDomains] : [...EXPLORATION_DOMAINS];
}

export function ExplorationControlsSection({ agentId, config, onChange }: ExplorationControlsSectionProps) {
  const [beamWidth, setBeamWidth] = useState<number>(config?.beamWidth ?? 3);
  const [maxSteps, setMaxSteps] = useState<number>(config?.maxSteps ?? 12);
  const [stopThreshold, setStopThreshold] = useState<number>(config?.stopConfidenceThreshold ?? 0.78);
  const [enabledDomains, setEnabledDomains] = useState<ExplorationDomain[]>(() => defaultDomains(config));
  const [selectionStrategy, setSelectionStrategy] = useState<ExplorationSelectionStrategy>(config?.selectionStrategy ?? 'choice');

  // biome-ignore lint/correctness/useExhaustiveDependencies: agent identity owns form reset boundary.
  useEffect(() => {
    setBeamWidth(config?.beamWidth ?? 3);
    setMaxSteps(config?.maxSteps ?? 12);
    setStopThreshold(config?.stopConfidenceThreshold ?? 0.78);
    setEnabledDomains(defaultDomains(config));
    setSelectionStrategy(config?.selectionStrategy ?? 'choice');
  }, [agentId]);

  const emit = (patch: Partial<AgentExplorationConfig>) => {
    onChange({
      beamWidth,
      maxSteps,
      stopConfidenceThreshold: stopThreshold,
      enabledDomains,
      selectionStrategy,
      ...patch,
    });
  };

  const toggleDomain = (domain: ExplorationDomain, checked: boolean) => {
    const nextSet = new Set(enabledDomains);
    if (checked) {
      nextSet.add(domain);
    } else if (nextSet.size > 1) {
      nextSet.delete(domain);
    }
    const next = EXPLORATION_DOMAINS.filter((item) => nextSet.has(item));
    setEnabledDomains(next);
    emit({ enabledDomains: next });
  };

  return (
    <CollapsibleCard defaultExpanded title={uiText('exploration.controls.title')} subtitle={uiText('exploration.controls.subtitle')}>
      <div data-exploration-controls-section="true">
        <InlineStatus>{uiText('exploration.controls.pureNotice')}</InlineStatus>

        <Slider
          label={uiText('exploration.controls.beamWidth')}
          value={beamWidth}
          min={1}
          max={6}
          step={1}
          help={uiText('exploration.controls.beamWidthHelp')}
          onChange={(v) => {
            const rounded = Math.round(v);
            setBeamWidth(rounded);
            emit({ beamWidth: rounded });
          }}
        />

        <Slider
          label={uiText('exploration.controls.maxSteps')}
          value={maxSteps}
          min={1}
          max={48}
          step={1}
          help={uiText('exploration.controls.maxStepsHelp')}
          onChange={(v) => {
            const rounded = Math.round(v);
            setMaxSteps(rounded);
            emit({ maxSteps: rounded });
          }}
        />

        <Slider
          label={uiText('exploration.controls.stopThreshold')}
          value={stopThreshold}
          min={0.4}
          max={0.95}
          step={0.02}
          help={uiText('exploration.controls.stopThresholdHelp')}
          onChange={(v) => {
            const normalized = Number(v.toFixed(2));
            setStopThreshold(normalized);
            emit({ stopConfidenceThreshold: normalized });
          }}
        />

        <div style={{ marginTop: 12 }}>
          <Text as="div" size={12} weight={600} style={{ marginBottom: 6 }}>
            {uiText('exploration.controls.domains')}
          </Text>
          <Grid gap={8}>
            {EXPLORATION_DOMAINS.map((domain) => (
              <Toggle
                key={domain}
                on={enabledDomains.includes(domain)}
                label={uiText(DOMAIN_LABEL_KEYS[domain])}
                onChange={(checked) => toggleDomain(domain, checked)}
              />
            ))}
          </Grid>
        </div>

        <div style={{ marginTop: 14 }}>
          <Text as="div" size={12} weight={600} style={{ marginBottom: 4 }}>
            {uiText('exploration.controls.strategy')}
          </Text>
          <Text as="div" size={11} tone="muted" style={{ marginBottom: 8 }}>
            {uiText('exploration.controls.strategyHelp')}
          </Text>
          <Grid gap={6}>
            {EXPLORATION_SELECTION_STRATEGIES.map((strategy) => {
              const selected = selectionStrategy === strategy;
              return (
                <button
                  key={strategy}
                  type="button"
                  aria-pressed={selected}
                  className={styles.strategyOption}
                  style={{
                    border: `1px solid ${selected ? 'var(--lk-accent)' : 'var(--lk-border)'}`,
                    background: selected ? 'color-mix(in srgb, var(--lk-accent) 12%, var(--lk-bg-2))' : 'var(--lk-bg-2)',
                    cursor: 'pointer',
                  }}
                  onClick={() => {
                    setSelectionStrategy(strategy);
                    emit({ selectionStrategy: strategy });
                  }}
                >
                  <Text as="span" size={12} weight={selected ? 700 : 500}>
                    {uiText(STRATEGY_LABEL_KEYS[strategy])}
                  </Text>
                </button>
              );
            })}
          </Grid>
        </div>
      </div>
    </CollapsibleCard>
  );
}
