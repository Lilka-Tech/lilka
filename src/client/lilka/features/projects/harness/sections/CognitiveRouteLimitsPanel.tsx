import type { CSSProperties } from 'react';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { BehaviorField } from '@/client/lilka/features/projects/harness/sections/BehaviorAgentCard';
import { t as uiText } from '@/client/lilka/i18n';

const COGNITIVE_FALLBACK_TRIGGERS = ['error', 'timeout', 'low_confidence', 'invalid_decision', 'stale', 'unsupported'] as const;

type CognitiveRouteLimitsPanelProps = {
  prompts: Record<string, string>;
  onChange: (prompts: Record<string, string>) => void;
  allowEscalation?: boolean;
};

const hint: CSSProperties = { margin: 0, fontSize: 11, lineHeight: 1.45, color: 'var(--lk-fg-3)' };

const triggerLabels: Record<(typeof COGNITIVE_FALLBACK_TRIGGERS)[number], string> = {
  error: 'trigger.error',
  timeout: 'trigger.timeout',
  low_confidence: 'trigger.low_confidence',
  invalid_decision: 'trigger.invalid_decision',
  stale: 'trigger.stale',
  unsupported: 'trigger.unsupported',
};

export function CognitiveRouteLimitsPanel({ prompts, onChange, allowEscalation = true }: CognitiveRouteLimitsPanelProps) {
  const set = (key: string, value: string) => onChange({ ...prompts, [key]: value });
  const active = new Set((prompts.fallbackOn ?? 'error,timeout,low_confidence,invalid_decision').split(',').map((item) => item.trim()));
  const toggleTrigger = (trigger: string, on: boolean) => {
    const next = new Set(active);
    if (on) next.add(trigger);
    else next.delete(trigger);
    set('fallbackOn', [...next].join(','));
  };

  return (
    <details style={{ border: '1px solid var(--lk-border)', borderRadius: 6, padding: '8px 10px' }}>
      <summary style={{ cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>{uiText('projects.runtimeContext.routeLimits')}</summary>
      <div style={{ display: 'grid', gap: 10, paddingTop: 10 }}>
        <p style={hint}>{uiText('projects.runtimeContext.routeLimitsHelp')}</p>
        {COGNITIVE_FALLBACK_TRIGGERS.map((trigger) => (
          <Toggle
            key={trigger}
            on={active.has(trigger)}
            label={uiText(`agents.cognitive.${triggerLabels[trigger]}`)}
            onChange={(on) => toggleTrigger(trigger, on)}
          />
        ))}
        {allowEscalation ? (
          <BehaviorField label={uiText('projects.runtimeContext.escalateTo')}>
            <select
              aria-label={uiText('projects.runtimeContext.escalateTo')}
              style={inputStyle}
              value={prompts.escalateTo ?? ''}
              onChange={(event) => set('escalateTo', event.target.value)}
            >
              <option value="">{uiText('projects.runtimeContext.escalateNone')}</option>
              <option value="reasoning">{uiText('projects.runtimeContext.escalateReasoning')}</option>
              <option value="generation">{uiText('projects.runtimeContext.escalateGeneration')}</option>
              <option value="coding">{uiText('projects.runtimeContext.escalateCoding')}</option>
            </select>
          </BehaviorField>
        ) : null}
        <BehaviorField label={uiText('projects.runtimeContext.onUnsupported')}>
          <select
            aria-label={uiText('projects.runtimeContext.onUnsupported')}
            style={inputStyle}
            value={prompts.onUnsupported ?? 'error'}
            onChange={(event) => set('onUnsupported', event.target.value)}
          >
            <option value="error">{uiText('projects.runtimeContext.unsupportedError')}</option>
            <option value="skip">{uiText('projects.runtimeContext.unsupportedSkip')}</option>
          </select>
        </BehaviorField>
        <BehaviorField label={uiText('projects.runtimeContext.timeoutMs')}>
          <input
            aria-label={uiText('projects.runtimeContext.timeoutMs')}
            type="number"
            min={100}
            max={300000}
            style={inputStyle}
            value={prompts.timeoutMs ?? '30000'}
            onChange={(event) => set('timeoutMs', event.target.value)}
          />
        </BehaviorField>
        <BehaviorField label={uiText('projects.runtimeContext.maxRetries')}>
          <input
            aria-label={uiText('projects.runtimeContext.maxRetries')}
            type="number"
            min={0}
            max={5}
            style={inputStyle}
            value={prompts.maxRetries ?? '0'}
            onChange={(event) => set('maxRetries', event.target.value)}
          />
        </BehaviorField>
      </div>
    </details>
  );
}
