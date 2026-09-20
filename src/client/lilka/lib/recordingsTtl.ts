export type RecordingTtlUnit = 'days' | 'weeks' | 'months' | 'years';

export type RecordingTtlValue = { kind: 'never' } | { kind: 'duration'; amount: number; unit: RecordingTtlUnit };

const UNIT_FACTORS: Record<RecordingTtlUnit, number> = {
  years: 365,
  months: 30,
  weeks: 7,
  days: 1,
};

const UNITS_BY_SIZE: RecordingTtlUnit[] = ['years', 'months', 'weeks', 'days'];

export const RECORDING_TTL_UNITS: RecordingTtlUnit[] = ['days', 'weeks', 'months', 'years'];

export const RECORDING_TTL_AMOUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export function encodeRecordingTtlValue(value: RecordingTtlValue): string {
  if (value.kind === 'never') return 'never';
  return `${value.amount}-${value.unit}`;
}

export function decodeRecordingTtlValue(token: string): RecordingTtlValue {
  if (token === 'never') return { kind: 'never' };
  const match = /^(\d+)-(days|weeks|months|years)$/.exec(token);
  if (!match) return { kind: 'never' };
  const amount = Number.parseInt(match[1], 10);
  const unit = match[2] as RecordingTtlUnit;
  if (!RECORDING_TTL_AMOUNTS.includes(amount as (typeof RECORDING_TTL_AMOUNTS)[number]) || !RECORDING_TTL_UNITS.includes(unit)) {
    return { kind: 'never' };
  }
  return { kind: 'duration', amount, unit };
}

export function recordingsTtlToDays(value: RecordingTtlValue): number | null {
  if (value.kind === 'never') return null;
  return value.amount * UNIT_FACTORS[value.unit];
}

export function recordingsTtlFromDays(days: number | null | undefined): RecordingTtlValue {
  if (days == null || days <= 0) return { kind: 'never' };

  for (const unit of UNITS_BY_SIZE) {
    const factor = UNIT_FACTORS[unit];
    if (days % factor !== 0) continue;
    const amount = days / factor;
    if (amount >= 1 && amount <= 12) return { kind: 'duration', amount, unit };
  }

  let best: RecordingTtlValue = { kind: 'duration', amount: 1, unit: 'days' };
  let bestError = Number.POSITIVE_INFINITY;
  for (const unit of UNITS_BY_SIZE) {
    const factor = UNIT_FACTORS[unit];
    for (const amount of RECORDING_TTL_AMOUNTS) {
      const error = Math.abs(days - amount * factor);
      if (error < bestError) {
        bestError = error;
        best = { kind: 'duration', amount, unit };
      }
    }
  }
  return best;
}

export function listRecordingTtlOptions(): RecordingTtlValue[] {
  const options: RecordingTtlValue[] = [{ kind: 'never' }];
  for (const unit of RECORDING_TTL_UNITS) {
    for (const amount of RECORDING_TTL_AMOUNTS) {
      options.push({ kind: 'duration', amount, unit });
    }
  }
  return options;
}
