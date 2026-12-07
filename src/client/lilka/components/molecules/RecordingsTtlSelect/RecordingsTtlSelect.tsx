import type { CSSProperties } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import {
  decodeRecordingTtlValue,
  encodeRecordingTtlValue,
  RECORDING_TTL_AMOUNTS,
  RECORDING_TTL_UNITS,
  type RecordingTtlUnit,
  type RecordingTtlValue,
} from '@/client/lilka/lib/recordingsTtl';
import { Stack } from '@/client/lilka/components/ui/layout';

export interface RecordingsTtlSelectProps {
  id: string;
  value: RecordingTtlValue;
  onChange: (value: RecordingTtlValue) => void;
  label?: string;
  helperText?: string;
  errorText?: string;
  disabled?: boolean;
  selectStyle?: CSSProperties;
}

const labelStyle: CSSProperties = {
  display: 'block',
  maxWidth: '100%',
  fontSize: 12,
  fontWeight: 600,
  lineHeight: '20px',
  color: 'var(--lk-fg-2)',
  overflowWrap: 'anywhere',
};

const helperStyle: CSSProperties = {
  margin: 0,
  maxWidth: '65ch',
  fontSize: 11.5,
  lineHeight: '20px',
  color: 'var(--lk-fg-3)',
  overflowWrap: 'anywhere',
};

const errorStyle: CSSProperties = {
  ...helperStyle,
  color: 'var(--lk-err)',
};

const UNIT_LABEL_KEYS: Record<RecordingTtlUnit, string> = {
  days: 'projects.recording.retention.unit.days.a1b2e3',
  weeks: 'projects.recording.retention.unit.weeks.a1b2e4',
  months: 'projects.recording.retention.unit.months.a1b2e5',
  years: 'projects.recording.retention.unit.years.a1b2e6',
};

const UNIT_OPTION_KEYS: Record<RecordingTtlUnit, { one: string; other: string }> = {
  days: {
    one: 'projects.recording.retention.option.day.one.a1b2e7',
    other: 'projects.recording.retention.option.day.other.a1b2e8',
  },
  weeks: {
    one: 'projects.recording.retention.option.week.one.a1b2e9',
    other: 'projects.recording.retention.option.week.other.a1b2ea',
  },
  months: {
    one: 'projects.recording.retention.option.month.one.a1b2eb',
    other: 'projects.recording.retention.option.month.other.a1b2ec',
  },
  years: {
    one: 'projects.recording.retention.option.year.one.a1b2ed',
    other: 'projects.recording.retention.option.year.other.a1b2ee',
  },
};

function formatDurationLabel(amount: number, unit: RecordingTtlUnit): string {
  const keys = UNIT_OPTION_KEYS[unit];
  const template = amount === 1 ? keys.one : keys.other;
  return uiText(template, { count: amount });
}

export function RecordingsTtlSelect({ id, value, onChange, label, helperText, errorText, disabled = false, selectStyle }: RecordingsTtlSelectProps) {
  const helperId = `${id}-helper`;
  const errorId = `${id}-error`;
  const isError = Boolean(errorText);

  return (
    <Stack gap={6} style={{ width: '100%', minWidth: 0 }}>
      {label ? (
        <label htmlFor={id} style={{ minWidth: 0 }}>
          <span style={labelStyle}>{label}</span>
        </label>
      ) : null}
      <select
        className="lk-select lk-control-compact"
        id={id}
        value={encodeRecordingTtlValue(value)}
        disabled={disabled}
        aria-describedby={isError ? errorId : helperText ? helperId : undefined}
        aria-invalid={isError || undefined}
        onChange={(event) => onChange(decodeRecordingTtlValue(event.target.value))}
        style={{
          ...(isError ? { borderColor: 'var(--lk-err)' } : {}),
          ...selectStyle,
        }}
      >
        <option value="never">{uiText('projects.recording.retention.never.a1b2e1')}</option>
        {RECORDING_TTL_UNITS.map((unit) => (
          <optgroup key={unit} label={uiText(UNIT_LABEL_KEYS[unit])}>
            {RECORDING_TTL_AMOUNTS.map((amount) => (
              <option key={`${amount}-${unit}`} value={`${amount}-${unit}`}>
                {formatDurationLabel(amount, unit)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {errorText ? (
        <p id={errorId} role="alert" style={errorStyle}>
          {errorText}
        </p>
      ) : helperText ? (
        <p id={helperId} style={helperStyle}>
          {helperText}
        </p>
      ) : null}
    </Stack>
  );
}
