/** Return the date `years` before `iso`, keeping ISO yyyy-mm-dd form. */
export function cutoffDate(iso: string, years: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCFullYear(date.getUTCFullYear() - years);
  return date.toISOString().slice(0, 10);
}

/**
 * Map a CFTC report date to the Friday closing week that PRECEDES it.
 * A Tuesday 2026-12-01 report therefore pairs with the 2026-11-27 weekly bar:
 * the prior week's price move is what the Tuesday snapshot can respond to.
 */
export function previousFriday(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  const day = date.getUTCDay();
  // Distance back to the most recent Friday (strictly before this date).
  const delta = ((day - 5 + 7) % 7) || 7;
  date.setUTCDate(date.getUTCDate() - delta);
  return date.toISOString().slice(0, 10);
}
