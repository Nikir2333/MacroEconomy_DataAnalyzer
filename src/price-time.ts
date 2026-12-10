'use strict';

// Date helpers shared by both price providers. All calculations use UTC so a
// weekly bar always ends on a Friday regardless of the machine's timezone.

const DAY_MS = 24 * 60 * 60 * 1000;

/** Parse yyyy-mm-dd into a UTC midnight Date. */
export function parseISODate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

/** Format a Date as yyyy-mm-dd. */
export function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Add whole days to an ISO date. */
export function addDays(value: string, days: number): string {
  return isoDate(new Date(parseISODate(value).getTime() + days * DAY_MS));
}

/**
 * Friday that closes the ISO week containing `value`.
 * Saturday/Sunday map to the Friday just gone, not the coming Friday.
 */
export function weekEndingFriday(value: string): string {
  const date = parseISODate(value);
  const day = date.getUTCDay(); // 0 = Sunday, 6 = Saturday
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const monday = new Date(date.getTime() + mondayOffset * DAY_MS);
  return isoDate(new Date(monday.getTime() + 4 * DAY_MS));
}

/**
 * Most recent Friday whose weekly bar can be considered complete.
 * A Friday is only published after the weekend, so running on Friday itself
 * still returns the previous Friday.
 */
export function lastCompletedFriday(now: Date = new Date()): string {
  const today = isoDate(now);
  const friday = weekEndingFriday(today);
  return friday < today ? friday : addDays(friday, -7);
}

/** Compact form used by the Eastmoney `beg` query parameter. */
export function compactDate(value: string): string {
  return value.replace(/-/g, '');
}
