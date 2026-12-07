import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
import { Panel } from '@/client/lilka/components/ui/panel';
import { Text } from '@/client/lilka/components/ui/text';
import {
  buildCronExpression,
  type CronSchedulePreset,
  type CronScheduleValue,
  normalizeDaysOfWeek,
  parseCronExpression,
} from '@/client/lilka/lib/cron-schedule.helper';
import { describeCronExpression } from '@/client/lilka/utils/describeCronExpression';
import { inputStyle } from './inputStyle';

type CronScheduleFieldProps = {
  expression: string;
  timezone: string;
  onExpressionChange: (expression: string) => void;
  onTimezoneChange: (timezone: string) => void;
  disabled?: boolean;
  fieldStyle?: CSSProperties;
  showTimezone?: boolean;
  invalid?: boolean;
};

const panelStyle: CSSProperties = {
  display: 'grid',
  gap: 14,
  padding: 14,
  borderRadius: 10,
  border: '1px solid var(--lk-border)',
  background: 'linear-gradient(180deg, color-mix(in oklab, var(--lk-bg-2) 90%, transparent), var(--lk-panel))',
};

const sectionLabelStyle: CSSProperties = {
  display: 'block',
  marginBottom: 8,
  letterSpacing: '0.05em',
  textTransform: 'uppercase',
};

const presetGroupStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 6,
};

const weekdayGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
  gap: 6,
};

const timeRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  width: 'fit-content',
};

const timeInputStyle: CSSProperties = {
  ...inputStyle,
  width: 56,
  textAlign: 'center',
  fontFamily: 'var(--lk-ff-mono)',
  fontVariantNumeric: 'tabular-nums',
  fontSize: 14,
  fontWeight: 600,
};

const timeSeparatorStyle: CSSProperties = {
  fontSize: 16,
  fontWeight: 700,
  color: 'var(--lk-fg-3)',
  lineHeight: 1,
};

const timezoneRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '0 10px',
  minHeight: 34,
};

const timezoneInputStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  border: 0,
  background: 'transparent',
  fontSize: 12.5,
  color: 'var(--lk-fg)',
  fontFamily: 'var(--lk-ff-mono)',
};

const PRESETS: Array<{ value: CronSchedulePreset; label: string }> = [
  { value: 'daily', label: uiText('cron.schedule.daily.a1c002') },
  { value: 'weekly', label: uiText('cron.schedule.weekly.a1c004') },
  { value: 'monthly', label: uiText('cron.schedule.monthly.a1c005') },
  { value: 'custom', label: uiText('cron.schedule.custom.a1c006') },
];

const WEEKDAYS: Array<{ value: number; label: string; ariaLabel: string }> = [
  { value: 0, label: uiText('cron.schedule.day.short.sun.a1c010'), ariaLabel: uiText('components.sunday.da4163') },
  { value: 1, label: uiText('cron.schedule.day.short.mon.a1c011'), ariaLabel: uiText('components.monday.825c26') },
  { value: 2, label: uiText('cron.schedule.day.short.tue.a1c012'), ariaLabel: uiText('improvements.tuesday.9ad399') },
  { value: 3, label: uiText('cron.schedule.day.short.wed.a1c013'), ariaLabel: uiText('components.wednesday.8b3289') },
  { value: 4, label: uiText('cron.schedule.day.short.thu.a1c014'), ariaLabel: uiText('components.thursday.665e99') },
  { value: 5, label: uiText('cron.schedule.day.short.fri.a1c015'), ariaLabel: uiText('components.friday.3a1466') },
  { value: 6, label: uiText('cron.schedule.day.short.sat.a1c016'), ariaLabel: uiText('improvements.saturday.1e73aa') },
];

function segmentButtonStyle(active: boolean): CSSProperties {
  return {
    minHeight: 32,
    padding: '6px 12px',
    borderRadius: 8,
    background: active ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
    color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
    fontFamily: 'var(--lk-ff)',
    fontSize: 12,
    fontWeight: active ? 700 : 600,
    lineHeight: 1.35,
    cursor: 'pointer',
  };
}

function weekdayButtonStyle(active: boolean): CSSProperties {
  return {
    minHeight: 36,
    padding: '6px 0',
    borderRadius: 8,
    background: active ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
    color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
    fontFamily: 'var(--lk-ff)',
    fontSize: 11,
    fontWeight: 700,
    cursor: 'pointer',
    transition: 'background 0.12s ease, color 0.12s ease',
  };
}

function clampTimePart(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.trunc(value)));
}

function formatTimePart(value: number, max: number): string {
  return String(clampTimePart(value, max)).padStart(2, '0');
}

export function CronScheduleField({
  expression,
  timezone,
  onExpressionChange,
  onTimezoneChange,
  disabled = false,
  fieldStyle = inputStyle,
  showTimezone = true,
  invalid = false,
}: CronScheduleFieldProps) {
  const [forcedPreset, setForcedPreset] = useState<CronSchedulePreset | null>(null);
  const parsed = useMemo(() => parseCronExpression(expression), [expression]);
  const activePreset = forcedPreset ?? parsed.preset;
  const schedule = forcedPreset ? { ...parsed, preset: forcedPreset } : parsed;
  const summary = describeCronExpression(expression, timezone) ?? expression;

  const applySchedule = (patch: Partial<CronScheduleValue>) => {
    const next = { ...schedule, ...patch };
    if (patch.preset === 'weekly' && !patch.daysOfWeek && normalizeDaysOfWeek(schedule.daysOfWeek).length === 0) {
      next.daysOfWeek = [1];
    }
    onExpressionChange(buildCronExpression(next));
  };

  const selectPreset = (preset: CronSchedulePreset) => {
    if (preset === 'custom') {
      setForcedPreset('custom');
      return;
    }
    setForcedPreset(null);
    applySchedule({ preset });
  };

  const updateHour = (raw: string) => {
    const parsedHour = Number.parseInt(raw, 10);
    applySchedule({ hour: Number.isFinite(parsedHour) ? clampTimePart(parsedHour, 23) : 0 });
  };

  const updateMinute = (raw: string) => {
    const parsedMinute = Number.parseInt(raw, 10);
    applySchedule({ minute: Number.isFinite(parsedMinute) ? clampTimePart(parsedMinute, 59) : 0 });
  };

  const toggleWeekday = (day: number) => {
    const current = normalizeDaysOfWeek(schedule.daysOfWeek);
    const next = current.includes(day) ? current.filter((value) => value !== day) : normalizeDaysOfWeek([...current, day]);
    if (next.length === 0) return;
    setForcedPreset(null);
    applySchedule({ preset: 'weekly', daysOfWeek: next });
  };

  const selectedDays = normalizeDaysOfWeek(schedule.daysOfWeek);

  return (
    <div style={panelStyle}>
      {expression.trim() ? (
        <Chip tone={invalid ? 'err' : 'accent'} leftIcon={<Icon name="Clock" size="sm" />}>
          {invalid ? uiText('console.invalid.cron.8223b6') : summary}
        </Chip>
      ) : null}

      <div>
        <Text as="span" size={10} weight={700} tone="muted" style={sectionLabelStyle}>{uiText('cron.schedule.frequency.a1c001')}</Text>
        <div role="radiogroup" aria-label={uiText('cron.schedule.frequency.a1c001')} style={presetGroupStyle}>
          {PRESETS.map((preset) => {
            const active = activePreset === preset.value;
            return (
              <button
                key={preset.value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                data-active={active ? 'true' : 'false'}
                className="cron-schedule-button"
                onClick={() => selectPreset(preset.value)}
                style={segmentButtonStyle(active)}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {activePreset === 'weekly' ? (
        <div>
          <Text as="span" size={10} weight={700} tone="muted" style={sectionLabelStyle}>{uiText('cron.schedule.day.of.week.a1c007')}</Text>
          <div role="group" aria-label={uiText('cron.schedule.day.of.week.a1c007')} style={weekdayGridStyle}>
            {WEEKDAYS.map((day) => {
              const active = selectedDays.includes(day.value);
              return (
                <button
                  key={day.value}
                  type="button"
                  aria-pressed={active}
                  aria-label={day.ariaLabel}
                  disabled={disabled}
                  data-active={active ? 'true' : 'false'}
                  className="cron-schedule-button"
                  onClick={() => toggleWeekday(day.value)}
                  style={{
                    ...weekdayButtonStyle(active),
                    opacity: disabled ? 0.55 : 1,
                    cursor: disabled ? 'not-allowed' : 'pointer',
                  }}
                >
                  {day.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {activePreset === 'monthly' ? (
        <div>
          <Text as="span" size={10} weight={700} tone="muted" style={sectionLabelStyle}>{uiText('cron.schedule.day.of.month.a1c008')}</Text>
          <input
            type="number"
            min={1}
            max={31}
            style={{ ...fieldStyle, width: 88, textAlign: 'center', fontFamily: 'var(--lk-ff-mono)', fontWeight: 600 }}
            value={schedule.dayOfMonth}
            onChange={(event) => applySchedule({ dayOfMonth: Number(event.target.value) })}
            disabled={disabled}
            aria-label={uiText('cron.schedule.day.of.month.a1c008')}
          />
        </div>
      ) : null}

      {activePreset !== 'custom' ? (
        <div>
          <Text as="span" size={10} weight={700} tone="muted" style={sectionLabelStyle}>{uiText('cron.schedule.time.a1c009')}</Text>
          <div style={timeRowStyle}>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={2}
              style={timeInputStyle}
              value={formatTimePart(schedule.hour, 23)}
              onChange={(event) => updateHour(event.target.value.replace(/\D/g, ''))}
              disabled={disabled}
              aria-label={uiText('cron.schedule.hour.a1c00a')}
            />
            <span style={timeSeparatorStyle} aria-hidden="true">
              :
            </span>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={2}
              style={timeInputStyle}
              value={formatTimePart(schedule.minute, 59)}
              onChange={(event) => updateMinute(event.target.value.replace(/\D/g, ''))}
              disabled={disabled}
              aria-label={uiText('cron.schedule.minute.a1c00b')}
            />
          </div>
        </div>
      ) : (
        <div>
          <Text as="span" size={10} weight={700} tone="muted" style={sectionLabelStyle}>{uiText('console.cron.expression.required.88f0fd')}</Text>
          <input
            style={{
              ...fieldStyle,
              fontFamily: 'var(--lk-ff-mono)',
              fontSize: 12.5,
            }}
            value={expression}
            onChange={(event) => onExpressionChange(event.target.value)}
            placeholder="0 9 * * 1-5"
            disabled={disabled}
            aria-label={uiText('console.cron.expression.required.88f0fd')}
            aria-invalid={invalid}
          />
        </div>
      )}

      {showTimezone ? (
        <div>
          <Text as="span" size={10} weight={700} tone="muted" style={sectionLabelStyle}>{uiText('projects.timezone.a1b2cf')}</Text>
          <Panel as="div" tone="muted" radius={8} style={timezoneRowStyle}>
            <Icon name="Web" size="sm" style={{ color: 'var(--lk-fg-3)', flexShrink: 0 }} />
            <input
              style={timezoneInputStyle}
              value={timezone}
              onChange={(event) => onTimezoneChange(event.target.value)}
              placeholder={uiText('schedule.timezone.example')}
              disabled={disabled}
              aria-label={uiText('projects.timezone.a1b2cf')}
            />
          </Panel>
        </div>
      ) : null}
    </div>
  );
}
