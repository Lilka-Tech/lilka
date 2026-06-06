import type { CSSProperties } from 'react';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { AGENT_CAPABILITY_MODE_OPTIONS } from './agentCapabilityMode.mappers';

export interface AgentCapabilityModePickerProps {
  label: string;
  description: string;
  value: AgentCapabilityMode;
  onChange: (value: AgentCapabilityMode) => void;
  disabled?: boolean;
}

const rowStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  minWidth: 0,
};

const headerStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  minWidth: 0,
};

const labelStyle: CSSProperties = {
  fontSize: 12.5,
  fontWeight: 600,
  color: 'var(--lk-fg)',
};

const descriptionStyle: CSSProperties = {
  fontSize: 11.5,
  color: 'var(--lk-fg-3)',
  lineHeight: 1.45,
};

const optionsStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))',
  gap: 8,
};

const optionButtonStyle: CSSProperties = {
  minHeight: 56,
  padding: '10px 12px',
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  cursor: 'pointer',
  textAlign: 'left',
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  minWidth: 0,
};

export function AgentCapabilityModePicker({ label, description, value, onChange, disabled = false }: AgentCapabilityModePickerProps) {
  const currentIndex = AGENT_CAPABILITY_MODE_OPTIONS.findIndex((option) => option.value === value);

  const moveSelection = (direction: 1 | -1) => {
    if (disabled) return;
    const nextIndex = (currentIndex + direction + AGENT_CAPABILITY_MODE_OPTIONS.length) % AGENT_CAPABILITY_MODE_OPTIONS.length;
    onChange(AGENT_CAPABILITY_MODE_OPTIONS[nextIndex].value);
  };

  return (
    <div style={rowStyle}>
      <div style={headerStyle}>
        <div style={labelStyle}>{label}</div>
        <div style={descriptionStyle}>{description}</div>
      </div>
      <div style={optionsStyle} role="radiogroup" aria-label={label}>
        {AGENT_CAPABILITY_MODE_OPTIONS.map((option) => {
          const active = option.value === value;
          return (
            // biome-ignore lint/a11y/useSemanticElements: custom option buttons preserve existing keyboard/click behavior while exposing radio state
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`${option.label}: ${option.help}`}
              disabled={disabled}
              onClick={() => onChange(option.value)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                  event.preventDefault();
                  moveSelection(1);
                }
                if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  moveSelection(-1);
                }
              }}
              style={{
                ...optionButtonStyle,
                borderColor: active ? 'var(--lk-accent)' : 'var(--lk-border)',
                background: active ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
                color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                cursor: disabled ? 'not-allowed' : 'pointer',
                opacity: disabled ? 0.65 : 1,
              }}
            >
              <span style={{ fontSize: 12.5, fontWeight: 600, color: active ? 'var(--lk-fg)' : 'var(--lk-fg-2)' }}>{option.label}</span>
              <span style={{ fontSize: 11, lineHeight: 1.4, color: 'var(--lk-fg-3)' }}>{option.help}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
