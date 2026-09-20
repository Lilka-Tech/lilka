import type { CSSProperties } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { BehaviorField } from '@/client/lilka/features/projects/harness/sections/BehaviorAgentCard';
import { t as uiText } from '@/client/lilka/i18n';

const phraseRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  minWidth: 0,
};

const phraseInputStyle: CSSProperties = {
  ...inputStyle,
  flex: 1,
  minWidth: 0,
};

export function parseActivityPhraseLines(value?: string): string[] {
  if (!value) return [''];
  const lines = value.split('\n');
  return lines.length > 0 ? lines : [''];
}

type ActivityMessagePhrasesFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
};

export function ActivityMessagePhrasesField({ label, value, onChange }: ActivityMessagePhrasesFieldProps) {
  const lines = parseActivityPhraseLines(value);

  const updateLines = (nextLines: string[]) => {
    onChange(nextLines.join('\n'));
  };

  const updateLine = (index: number, nextValue: string) => {
    const nextLines = [...lines];
    nextLines[index] = nextValue;
    updateLines(nextLines);
  };

  const addLine = () => {
    // Do not stack empty rows: only add another option when every existing one
    // already has content.
    if (lines.some((line) => line.trim().length === 0)) return;
    updateLines([...lines, '']);
  };

  const removeLine = (index: number) => {
    if (lines.length <= 1) {
      onChange('');
      return;
    }
    updateLines(lines.filter((_, lineIndex) => lineIndex !== index));
  };

  return (
    <BehaviorField label={label}>
      <div style={{ display: 'grid', gap: 8 }}>
        {lines.map((line, index) => (
          <div key={`${label}-${index}`} style={phraseRowStyle}>
            <input
              type="text"
              aria-label={`${label} ${index + 1}`}
              value={line}
              onChange={(event) => updateLine(index, event.target.value)}
              style={phraseInputStyle}
            />
            {lines.length > 1 ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                iconOnly
                aria-label={uiText('projects.remove.option.a1b2f0')}
                onClick={() => removeLine(index)}
                style={{ minHeight: 34, height: 34, width: 34 }}
              >
                <Icon name="X" size="sm" />
              </Button>
            ) : null}
          </div>
        ))}
        <div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            iconOnly
            aria-label={uiText('projects.add.option.a1b2ef')}
            title={uiText('projects.add.option.a1b2ef')}
            onClick={addLine}
            style={{ minHeight: 28, height: 28, width: 28, border: '1px solid var(--lk-border)' }}
          >
            <Icon name="Plus" size="sm" />
          </Button>
        </div>
      </div>
    </BehaviorField>
  );
}

export const STREAMING_STATUS_PHRASE_KEYS = ['activitySummary', 'connecting', 'compacting', 'reasoning', 'toolCalling', 'generating'] as const;

export const STREAMING_STATUS_PHRASE_LABELS: Record<(typeof STREAMING_STATUS_PHRASE_KEYS)[number], string> = {
  activitySummary: uiText('projects.activity.summary.7f2e10'),
  connecting: uiText('projects.connection.ef46fe'),
  compacting: uiText('conversation-debugger.compression.c17feb'),
  reasoning: uiText('components.reasoning.b25905'),
  toolCalling: uiText('projects.tools.tool.5f403b'),
  generating: uiText('components.response.40f5bf'),
};
