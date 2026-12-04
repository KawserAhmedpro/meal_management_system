/**
 * Meal Selection Deadline Utilities — Asia/Dhaka (Bangladesh Standard Time, UTC+6)
 *
 * Business Rule:
 * - Members can change their own meal status for a target date `D`
 *   only BEFORE 10:00 PM (22:00:00) Asia/Dhaka on the previous night (`D - 1 day`).
 * - At exact 22:00:00.000 Asia/Dhaka on `D - 1`, `D` becomes locked for Members.
 * - Server enforcement in Firestore Security Rules uses `request.time` with identical
 *   UTC arithmetic: `timestamp.date(Y, M, D) - duration.value(8, 'h')`.
 */

export const DHAKA_TIMEZONE = 'Asia/Dhaka';
export const DHAKA_UTC_OFFSET_MS = 6 * 60 * 60 * 1000;

export interface DhakaDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number;
  second: number;
  dateStr: string; // YYYY-MM-DD
  monthStr: string; // YYYY-MM
}

/**
 * Validates that a string is a genuine calendar date in YYYY-MM-DD format.
 */
export function isValidDateString(dateStr: string): boolean {
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Extracts calendar and time components in Asia/Dhaka for any UTC epoch timestamp.
 */
export function getDhakaDateParts(utcMs: number): DhakaDateParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: DHAKA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(new Date(utcMs));
  const lookup: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      lookup[part.type] = part.value;
    }
  }

  const year = Number(lookup.year);
  const month = Number(lookup.month);
  const day = Number(lookup.day);
  const hour = Number(lookup.hour) % 24;
  const minute = Number(lookup.minute);
  const second = Number(lookup.second);

  const monthStr = `${year}-${String(month).padStart(2, '0')}`;
  const dateStr = `${monthStr}-${String(day).padStart(2, '0')}`;

  return { year, month, day, hour, minute, second, dateStr, monthStr };
}

export function getDhakaDateString(utcMs: number): string {
  return getDhakaDateParts(utcMs).dateStr;
}

export function getDhakaMonthString(utcMs: number): string {
  return getDhakaDateParts(utcMs).monthStr;
}

/**
 * Adds signed calendar days to a YYYY-MM-DD string safely using UTC calendar arithmetic.
 */
export function addDaysToDateString(dateStr: string, deltaDays: number): string {
  if (!isValidDateString(dateStr)) {
    throw new Error(`Invalid date string: ${dateStr}`);
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function getTomorrowDhakaDateString(utcMs: number): string {
  return addDaysToDateString(getDhakaDateString(utcMs), 1);
}

/**
 * Returns the exact UTC epoch millisecond at which Member meal editing locks
 * for `targetDateStr` (YYYY-MM-DD):
 *   (targetDateStr - 1 day) at 22:00:00.000 Asia/Dhaka
 *   = (targetDateStr - 1 day) at 16:00:00.000 UTC
 *   = Date.UTC(y, m - 1, d, 0, 0, 0) - 8 hours
 */
export function getMealDeadlineUtcMs(targetDateStr: string): number {
  if (!isValidDateString(targetDateStr)) {
    throw new Error(`Invalid target meal date: ${targetDateStr}`);
  }
  const [y, m, d] = targetDateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 0, 0, 0, 0) - 8 * 60 * 60 * 1000;
}

/**
 * Returns true if the 10:00 PM Asia/Dhaka previous-night deadline has arrived or passed.
 * At exact 10:00:00 PM (`nowMs === deadlineMs`), the meal selection IS locked.
 */
export function isMealLockedForMember(targetDateStr: string, serverNowMs: number): boolean {
  if (!isValidDateString(targetDateStr)) return true;
  if (!Number.isFinite(serverNowMs)) return true;
  return serverNowMs >= getMealDeadlineUtcMs(targetDateStr);
}

/**
 * Formats an epoch timestamp in readable Asia/Dhaka clock string.
 */
export function formatDhakaDateTime(utcMs: number): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: DHAKA_TIMEZONE,
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(new Date(utcMs));
}

export function getMealDeadlineDisplay(targetDateStr: string): string {
  if (!isValidDateString(targetDateStr)) return 'Invalid date';
  const prevDate = addDaysToDateString(targetDateStr, -1);
  const [y, m, d] = prevDate.split('-').map(Number);
  const labelDate = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  }).format(new Date(Date.UTC(y, m - 1, d)));
  return `10:00 PM BD Time on ${labelDate}`;
}

export function getRemainingTimeLabel(targetDateStr: string, serverNowMs: number): string {
  const deadlineMs = getMealDeadlineUtcMs(targetDateStr);
  const diffMs = deadlineMs - serverNowMs;
  if (diffMs <= 0) {
    return 'Locked (10:00 PM BD deadline passed)';
  }
  const totalMinutes = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return `${days}d ${hours}h ${minutes}m left until lock`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m left until 10:00 PM lock`;
  }
  return `${minutes}m left until 10:00 PM lock`;
}
