/** Matches the first day of a calendar month, such as `2026-08-01`. */
export const calendarMonthPattern = /^\d{4}-(0[1-9]|1[0-2])-01$/u;

export function isCalendarMonth(value: unknown): value is string {
  return typeof value === 'string' && calendarMonthPattern.test(value);
}

/** Moves a valid calendar month by whole months; negative moves back. */
function shiftMonth(month: string, months: number): string {
  const date = new Date(`${month}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
}

export function previousMonthOf(month: string): string {
  return shiftMonth(month, -1);
}

export function nextMonthOf(month: string): string {
  return shiftMonth(month, 1);
}

export function isIsoTimestamp(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.includes('T') &&
    !Number.isNaN(Date.parse(value))
  );
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function hasOnlyKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

/**
 * Writes euro cents as `€1,670`, with cents only when there are any. Losses have
 * a real minus sign; `signed` also gives gains a plus sign.
 */
export function formatEur(
  cents: number,
  { signed = false }: { signed?: boolean } = {},
): string {
  const digits = Math.abs(cents).toString().padStart(3, '0');
  const euros = digits.slice(0, -2).replace(/\B(?=(\d{3})+$)/gu, ',');
  const rest = digits.slice(-2);
  const sign = cents < 0 ? '−' : signed && cents > 0 ? '+' : '';
  return `${sign}€${euros}${rest === '00' ? '' : `.${rest}`}`;
}
