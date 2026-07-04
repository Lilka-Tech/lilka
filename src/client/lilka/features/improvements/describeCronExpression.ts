const WEEKDAY_LABELS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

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
      if (Number.isFinite(every) && every > 0) return `A cada ${every} minutos${tzSuffix}`;
    }
    if (hour.startsWith('*/')) {
      const every = Number.parseInt(hour.slice(2), 10);
      if (Number.isFinite(every) && every > 0) return `A cada ${every} horas${tzSuffix}`;
    }
    if (/^\d+$/.test(minute) && /^\d+$/.test(hour)) {
      return `Diariamente às ${pad2(Number(hour))}:${pad2(Number(minute))}${tzSuffix}`;
    }
  }

  if (dayOfMonth === '*' && month === '*' && dayOfWeek === '1-5' && /^\d+$/.test(minute) && /^\d+$/.test(hour)) {
    return `Dias úteis às ${pad2(Number(hour))}:${pad2(Number(minute))}${tzSuffix}`;
  }

  if (dayOfMonth === '*' && month === '*' && /^\d$/.test(dayOfWeek) && /^\d+$/.test(minute) && /^\d+$/.test(hour)) {
    const weekday = WEEKDAY_LABELS[Number(dayOfWeek)] ?? dayOfWeek;
    return `Toda ${weekday} às ${pad2(Number(hour))}:${pad2(Number(minute))}${tzSuffix}`;
  }

  return trimmed;
}
