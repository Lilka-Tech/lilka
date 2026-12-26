import type { UsageSubscriptionQuotaWindow } from '../entities/usage-subscription.entity';

export type UsageDateRangePreset = 'today' | '7d' | '30d' | '90d' | 'month' | 'all';
export type UsageGranularity = 'daily' | 'weekly' | 'monthly';

export type LocalDateParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

export type UsageTimeBuckets = {
  localDay: string;
  localWeek: string;
  localMonth: string;
};

export type ResolvedDateRange = {
  fromDay: string | null;
  toDay: string;
};

export type ResolvedQuotaWindow = {
  startMs: number;
  endMs: number;
  resetsAtIso: string;
};

const MS_PER_DAY = 86_400_000;
const MS_PER_5H = 5 * 60 * 60 * 1000;
const YMD_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const dateTimeFormatterCache = new Map<string, Intl.DateTimeFormat>();
const validatedTimezoneCache = new Map<string, string>();
const bucketSlotCache = new Map<string, UsageTimeBuckets>();
const BUCKET_SLOT_MS = 15 * 60 * 1000;
const MAX_BUCKET_CACHE_ENTRIES = 8_192;

export function resolveTimezone(tz?: string | null): string {
  const candidate = tz?.trim() || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const cached = validatedTimezoneCache.get(candidate);
  if (cached) return cached;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate });
    validatedTimezoneCache.set(candidate, candidate);
    return candidate;
  } catch {
    validatedTimezoneCache.set(candidate, 'UTC');
    return 'UTC';
  }
}

function getDateTimeFormatter(tz: string): Intl.DateTimeFormat {
  const cached = dateTimeFormatterCache.get(tz);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  dateTimeFormatterCache.set(tz, formatter);
  return formatter;
}

export function localDateParts(epochMs: number, tz?: string | null): LocalDateParts {
  const safeTz = resolveTimezone(tz);
  const safeMs = Number.isFinite(epochMs) ? epochMs : Date.now();
  const parts = getDateTimeFormatter(safeTz).formatToParts(new Date(safeMs));
  let year = 1970;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let second = 0;

  for (const part of parts) {
    if (part.type === 'year') year = Number(part.value);
    else if (part.type === 'month') month = Number(part.value);
    else if (part.type === 'day') day = Number(part.value);
    else if (part.type === 'hour') hour = Number(part.value) % 24;
    else if (part.type === 'minute') minute = Number(part.value);
    else if (part.type === 'second') second = Number(part.value);
  }
  return { year, month, day, hour, minute, second };
}

export function isoWeekFromYmd(year: number, month: number, day: number): string {
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  const dayNum = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum);
  const isoYear = utcDate.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const weekNo = Math.ceil(((utcDate.getTime() - yearStart.getTime()) / MS_PER_DAY + 1) / 7);
  return `${isoYear}-W${String(weekNo).padStart(2, '0')}`;
}

export function toBuckets(epochMs: number, tz?: string | null): UsageTimeBuckets {
  const safeMs = Number.isFinite(epochMs) && epochMs > 0 ? epochMs : Date.now();
  const safeTz = resolveTimezone(tz);
  const slotKey = `${safeTz}:${Math.floor(safeMs / BUCKET_SLOT_MS)}`;
  const cached = bucketSlotCache.get(slotKey);
  if (cached) return cached;

  const { year, month, day } = localDateParts(safeMs, safeTz);
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  const computed: UsageTimeBuckets = {
    localDay: `${y}-${m}-${d}`,
    localWeek: isoWeekFromYmd(year, month, day),
    localMonth: `${y}-${m}`,
  };
  if (bucketSlotCache.size >= MAX_BUCKET_CACHE_ENTRIES) {
    bucketSlotCache.clear();
  }
  bucketSlotCache.set(slotKey, computed);
  return computed;
}

export function addDaysYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${String(utcDate.getUTCFullYear()).padStart(4, '0')}-${String(utcDate.getUTCMonth() + 1).padStart(2, '0')}-${String(utcDate.getUTCDate()).padStart(2, '0')}`;
}

export function countRangeDays(fromDay: string | null, toDay: string | null): number {
  if (!fromDay || !toDay || !YMD_PATTERN.test(fromDay) || !YMD_PATTERN.test(toDay)) return 1;
  const startMs = Date.parse(`${fromDay}T00:00:00Z`);
  const endMs = Date.parse(`${toDay}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return 1;
  return Math.max(1, Math.round((endMs - startMs) / MS_PER_DAY) + 1);
}

export function listDaysBetween(fromYmd: string, toYmd: string): string[] {
  const out: string[] = [];
  if (!fromYmd || !toYmd || fromYmd > toYmd) return out;
  let current = fromYmd;
  let guard = 0;
  while (current <= toYmd && guard < 4000) {
    out.push(current);
    current = addDaysYmd(current, 1);
    guard += 1;
  }
  return out;
}

export function listWeeksBetween(fromYmd: string, toYmd: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const day of listDaysBetween(fromYmd, toYmd)) {
    const [y, m, d] = day.split('-').map(Number);
    const week = isoWeekFromYmd(y, m, d);
    if (!seen.has(week)) {
      seen.add(week);
      out.push(week);
    }
  }
  return out;
}

export function listMonthsBetween(fromMonth: string, toMonth: string): string[] {
  const out: string[] = [];
  if (!fromMonth || !toMonth || fromMonth > toMonth) return out;
  let [year, month] = fromMonth.split('-').map(Number);
  const [endYear, endMonth] = toMonth.split('-').map(Number);
  let guard = 0;
  while ((year < endYear || (year === endYear && month <= endMonth)) && guard < 240) {
    out.push(`${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
    guard += 1;
  }
  return out;
}

export function resolveDateRange(options?: {
  range?: UsageDateRangePreset | string;
  from?: string | null;
  to?: string | null;
  tz?: string | null;
  nowMs?: number;
}): ResolvedDateRange {
  const range = options?.range ?? '30d';
  const tz = resolveTimezone(options?.tz);
  const nowMs = options?.nowMs ?? Date.now();
  const today = toBuckets(nowMs, tz).localDay;

  if (options?.from && options?.to && YMD_PATTERN.test(options.from) && YMD_PATTERN.test(options.to)) {
    return options.from <= options.to ? { fromDay: options.from, toDay: options.to } : { fromDay: options.to, toDay: options.from };
  }

  switch (range) {
    case 'today':
      return { fromDay: today, toDay: today };
    case '7d':
      return { fromDay: addDaysYmd(today, -6), toDay: today };
    case '30d':
      return { fromDay: addDaysYmd(today, -29), toDay: today };
    case '90d':
      return { fromDay: addDaysYmd(today, -89), toDay: today };
    case 'month':
      return { fromDay: `${today.slice(0, 7)}-01`, toDay: today };
    case 'all':
      return { fromDay: null, toDay: today };
    default:
      return { fromDay: addDaysYmd(today, -29), toDay: today };
  }
}

export function previousDateRange(fromDay: string | null, toDay: string | null): { fromDay: string; toDay: string } | null {
  if (!fromDay || !toDay || !YMD_PATTERN.test(fromDay) || !YMD_PATTERN.test(toDay)) return null;
  const spanDays = countRangeDays(fromDay, toDay);
  return {
    fromDay: addDaysYmd(fromDay, -spanDays),
    toDay: addDaysYmd(fromDay, -1),
  };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function zonedMidnightToEpochMs(year: number, month: number, day: number, tz: string): number {
  const targetUtc = Date.UTC(year, month - 1, day, 0, 0, 0);
  let guess = targetUtc;
  for (let i = 0; i < 2; i += 1) {
    const parts = localDateParts(guess, tz);
    const localAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    const diffMs = localAsUtc - targetUtc;
    if (diffMs === 0) break;
    guess -= diffMs;
  }
  return guess;
}

function shiftMonth(year: number, month: number, deltaMonths: number): { year: number; month: number } {
  const totalMonths = year * 12 + (month - 1) + deltaMonths;
  return {
    year: Math.floor(totalMonths / 12),
    month: (totalMonths % 12) + 1,
  };
}

function resolveRolling5hWindow(nowMs: number, oldestEventInWindowMs?: number | null): ResolvedQuotaWindow {
  const startMs = nowMs - MS_PER_5H;
  const hasOldest =
    typeof oldestEventInWindowMs === 'number' && Number.isFinite(oldestEventInWindowMs) && oldestEventInWindowMs >= startMs && oldestEventInWindowMs <= nowMs;
  const resetMs = hasOldest ? oldestEventInWindowMs + MS_PER_5H : nowMs + MS_PER_5H;
  return {
    startMs,
    endMs: nowMs,
    resetsAtIso: new Date(resetMs).toISOString(),
  };
}

export function resolveCurrentQuotaWindow(
  window: UsageSubscriptionQuotaWindow,
  renewalDayOfMonth?: number | null,
  nowMs = Date.now(),
  tz?: string | null,
  oldestEventInWindowMs?: number | null,
): ResolvedQuotaWindow {
  if (window === 'rolling_5h') {
    return resolveRolling5hWindow(nowMs, oldestEventInWindowMs);
  }

  const safeTz = resolveTimezone(tz);

  const today = localDateParts(nowMs, safeTz);

  if (window === 'daily') {
    const startMs = zonedMidnightToEpochMs(today.year, today.month, today.day, safeTz);
    const tomorrowYmd = addDaysYmd(`${String(today.year).padStart(4, '0')}-${String(today.month).padStart(2, '0')}-${String(today.day).padStart(2, '0')}`, 1);
    const [ny, nm, nd] = tomorrowYmd.split('-').map(Number);
    const endMs = zonedMidnightToEpochMs(ny, nm, nd, safeTz);
    return { startMs, endMs, resetsAtIso: new Date(endMs).toISOString() };
  }

  if (window === 'weekly') {
    const todayYmd = `${String(today.year).padStart(4, '0')}-${String(today.month).padStart(2, '0')}-${String(today.day).padStart(2, '0')}`;
    const utcDay = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay();
    const daysSinceMonday = utcDay === 0 ? 6 : utcDay - 1;
    const mondayYmd = addDaysYmd(todayYmd, -daysSinceMonday);
    const nextMondayYmd = addDaysYmd(mondayYmd, 7);
    const [sy, sm, sd] = mondayYmd.split('-').map(Number);
    const [ey, em, ed] = nextMondayYmd.split('-').map(Number);
    const startMs = zonedMidnightToEpochMs(sy, sm, sd, safeTz);
    const endMs = zonedMidnightToEpochMs(ey, em, ed, safeTz);
    return { startMs, endMs, resetsAtIso: new Date(endMs).toISOString() };
  }

  const desiredDay = renewalDayOfMonth && Number.isInteger(renewalDayOfMonth) ? Math.min(31, Math.max(1, renewalDayOfMonth)) : 1;
  const currentMonthRenewalDay = Math.min(desiredDay, daysInMonth(today.year, today.month));

  let startYear = today.year;
  let startMonth = today.month;
  let startDay = currentMonthRenewalDay;
  let endYear: number;
  let endMonth: number;
  let endDay: number;

  if (today.day >= currentMonthRenewalDay) {
    const next = shiftMonth(today.year, today.month, 1);
    endYear = next.year;
    endMonth = next.month;
    endDay = Math.min(desiredDay, daysInMonth(endYear, endMonth));
  } else {
    const prev = shiftMonth(today.year, today.month, -1);
    startYear = prev.year;
    startMonth = prev.month;
    startDay = Math.min(desiredDay, daysInMonth(startYear, startMonth));
    endYear = today.year;
    endMonth = today.month;
    endDay = currentMonthRenewalDay;
  }

  const startMs = zonedMidnightToEpochMs(startYear, startMonth, startDay, safeTz);
  const endMs = zonedMidnightToEpochMs(endYear, endMonth, endDay, safeTz);
  return { startMs, endMs, resetsAtIso: new Date(endMs).toISOString() };
}
