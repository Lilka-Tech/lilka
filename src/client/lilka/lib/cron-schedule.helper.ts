export type CronSchedulePreset = 'daily' | 'weekly' | 'monthly' | 'custom';

export type CronScheduleValue = {
  preset: CronSchedulePreset;
  hour: number;
  minute: number;
  daysOfWeek: number[];
  dayOfMonth: number;
  expression: string;
};

export const DEFAULT_CRON_SCHEDULE: CronScheduleValue = {
  preset: 'daily',
  hour: 9,
  minute: 0,
  daysOfWeek: [1],
  dayOfMonth: 1,
  expression: '0 9 * * *',
};

export function normalizeDaysOfWeek(days: number[] | undefined): number[] {
  const unique = [...new Set((days ?? []).map((day) => clamp(day, 0, 6)))].sort((left, right) => left - right);
  return unique;
}

export function buildCronExpression(value: Pick<CronScheduleValue, 'preset' | 'hour' | 'minute' | 'daysOfWeek' | 'dayOfMonth' | 'expression'>): string {
  const minute = clamp(value.minute, 0, 59);
  const hour = clamp(value.hour, 0, 23);
  switch (value.preset) {
    case 'daily':
      return `${minute} ${hour} * * *`;
    case 'weekly': {
      const days = normalizeDaysOfWeek(value.daysOfWeek);
      const dayField = days.length > 0 ? days.join(',') : '1';
      return `${minute} ${hour} * * ${dayField}`;
    }
    case 'monthly':
      return `${minute} ${hour} ${clamp(value.dayOfMonth, 1, 31)} * *`;
    case 'custom':
      return value.expression.trim() || DEFAULT_CRON_SCHEDULE.expression;
    default:
      return DEFAULT_CRON_SCHEDULE.expression;
  }
}

export function parseDaysOfWeek(field: string): number[] | null {
  if (!field || field === '*') return null;
  if (field === '1-5') return [1, 2, 3, 4, 5];
  if (/^\d$/.test(field)) return [Number(field)];
  if (/^(\d+,)+\d+$|^\d+,\d+$/.test(field)) {
    const days = field
      .split(',')
      .map((part) => Number(part))
      .filter((day) => day >= 0 && day <= 6);
    return days.length > 0 ? normalizeDaysOfWeek(days) : null;
  }
  return null;
}

export function parseCronExpression(expression: string | null | undefined): CronScheduleValue {
  const trimmed = expression?.trim() || '';
  if (!trimmed) return { ...DEFAULT_CRON_SCHEDULE };

  const parts = trimmed.split(/\s+/);
  if (parts.length !== 5) {
    return { ...DEFAULT_CRON_SCHEDULE, preset: 'custom', expression: trimmed };
  }

  const [minutePart, hourPart, dayOfMonth, month, dayOfWeek] = parts;
  const isDigit = (value: string) => /^\d+$/.test(value);
  const minute = isDigit(minutePart) ? Number(minutePart) : 0;
  const hour = isDigit(hourPart) ? Number(hourPart) : 9;

  if (isDigit(minutePart) && isDigit(hourPart) && dayOfMonth === '*' && month === '*' && dayOfWeek === '*') {
    return { preset: 'daily', hour, minute, daysOfWeek: [1], dayOfMonth: 1, expression: trimmed };
  }

  const days = parseDaysOfWeek(dayOfWeek);
  if (isDigit(minutePart) && isDigit(hourPart) && dayOfMonth === '*' && month === '*' && days) {
    return { preset: 'weekly', hour, minute, daysOfWeek: days, dayOfMonth: 1, expression: trimmed };
  }

  if (isDigit(minutePart) && isDigit(hourPart) && isDigit(dayOfMonth) && month === '*' && dayOfWeek === '*') {
    return { preset: 'monthly', hour, minute, daysOfWeek: [1], dayOfMonth: Number(dayOfMonth), expression: trimmed };
  }

  return { preset: 'custom', hour, minute, daysOfWeek: [1], dayOfMonth: 1, expression: trimmed };
}

export function behaviorHookCronSubscriberId(bindingId: string): string {
  return `behavior-hook:${bindingId}`;
}

export function isBehaviorHookCronSubscriber(subscriberId: string): boolean {
  return subscriberId.startsWith('behavior-hook:');
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
