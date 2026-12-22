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
