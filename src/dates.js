/** Small date helpers — kept apart so the domain classes stay free of date arithmetic. */

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Midnight-normalised copy of a date, so day arithmetic is not skewed by clock time. */
export function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function addDays(date, days) {
  const d = startOfDay(date);
  d.setDate(d.getDate() + days);
  return d;
}

/** Whole days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from, to) {
  return Math.round((startOfDay(to) - startOfDay(from)) / MS_PER_DAY);
}

export function addHours(date, hours) {
  return new Date(new Date(date).getTime() + hours * 60 * 60 * 1000);
}

/**
 * ISO-style YYYY-MM-DD built from *local* calendar parts.
 * `toISOString()` would be wrong here: it re-projects local midnight into UTC
 * and can slide the answer back a day for positive-offset timezones.
 */
export function formatDate(date) {
  if (!date) return '—';
  const d = startOfDay(date);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}
