import { t as uiText } from '@/client/lilka/i18n';

const WEEKDAY_LABELS = [
  uiText('components.sunday.da4163'),
  uiText('components.monday.825c26'),
  uiText('improvements.tuesday.9ad399'),
  uiText('components.wednesday.8b3289'),
  uiText('components.thursday.665e99'),
  uiText('components.friday.3a1466'),
  uiText('improvements.saturday.1e73aa'),
];

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function describeCronExpression(expression: string | null | undefined, timezone?: string | null): string | null {
  const trimmed = expression?.trim();
  if (!trimmed) return null;

  const parts = trimmed.split(/\s+/);
  if (parts.length !== 5) return trimmed;

  const [minute, hour, dayOfMonth, month, dayOfWeek] = parts;
  const tzSuffix = timezone?.trim() ? ` (${timezone.trim()})` : '';

  if (dayOfMonth === '*' && month === '*' && dayOfWeek === '*') {
    if (minute.startsWith('*/')) {
      const every = Number.parseInt(minute.slice(2), 10);
      if (Number.isFinite(every) && every > 0) return uiText('improvements.every.minutes.8c29ab', { value0: every, value1: tzSuffix });
    }
    if (hour.startsWith('*/')) {
      const every = Number.parseInt(hour.slice(2), 10);
      if (Number.isFinite(every) && every > 0) return uiText('improvements.every.hours.bb8bed', { value0: every, value1: tzSuffix });
    }
    if (/^\d+$/.test(minute) && /^\d+$/.test(hour)) {
      return uiText('improvements.daily.at.d87328', { value0: pad2(Number(hour)), value1: pad2(Number(minute)), value2: tzSuffix });
    }
  }

  if (dayOfMonth === '*' && month === '*' && dayOfWeek === '1-5' && /^\d+$/.test(minute) && /^\d+$/.test(hour)) {
    return uiText('improvements.weekdays.at.885051', { value0: pad2(Number(hour)), value1: pad2(Number(minute)), value2: tzSuffix });
  }

  if (dayOfMonth === '*' && month === '*' && /^\d$/.test(dayOfWeek) && /^\d+$/.test(minute) && /^\d+$/.test(hour)) {
    const weekday = WEEKDAY_LABELS[Number(dayOfWeek)] ?? dayOfWeek;
    return uiText('improvements.every.at.08c47c', { value0: weekday, value1: pad2(Number(hour)), value2: pad2(Number(minute)), value3: tzSuffix });
  }

  return trimmed;
}
