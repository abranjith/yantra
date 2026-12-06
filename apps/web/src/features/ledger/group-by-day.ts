/**
 * Day groups for the Ledger's History (FEAT-073 TASK-006, Interface Study 02
 * `Ledger`): runs, newest first, under Today, Yesterday, "Earlier this week"
 * (the rest of the same ISO week) and then one heading per day ("Nov 20", or
 * "Nov 20, 2025" in another year).
 *
 * Grouping runs over every loaded row, so a group that continues onto the
 * next cursor page keeps one heading. Days are local calendar days, so a
 * daylight-saving change never splits or merges one.
 */

/** A day heading inserted between runs. */
export interface DayHeading {
  readonly kind: 'day';
  /** Stable across pages: `day:<label>`. */
  readonly key: string;
  readonly label: string;
}

/** The local calendar day of `time`, as `YYYY-MM-DD`. */
export function localDay(time: Date): string {
  const year = String(time.getFullYear());
  const month = String(time.getMonth() + 1).padStart(2, '0');
  const day = String(time.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Monday (local) of the ISO week holding `time`, as a local day. */
function isoWeekStart(time: Date): string {
  const start = new Date(time.getFullYear(), time.getMonth(), time.getDate());
  // getDay: Sunday 0 … Saturday 6; ISO weeks start on Monday.
  const back = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - back);
  return localDay(start);
}

const MONTH_DAY = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const MONTH_DAY_YEAR = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

/** The heading a run started at `iso` sits under, seen from `now`. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const time = new Date(Date.parse(iso));
  if (Number.isNaN(time.getTime())) return 'Unknown day';
  const day = localDay(time);
  if (day === localDay(now)) return 'Today';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (day === localDay(yesterday)) return 'Yesterday';
  if (time.getTime() < now.getTime() && isoWeekStart(time) === isoWeekStart(now)) {
    return 'Earlier this week';
  }
  return time.getFullYear() === now.getFullYear()
    ? MONTH_DAY.format(time)
    : MONTH_DAY_YEAR.format(time);
}

/**
 * `rows` with a {@link DayHeading} before the first run of each group. Rows
 * must already be newest first; a heading appears once, where its group
 * starts.
 */
export function groupByDay<T>(
  rows: readonly T[],
  startedAt: (row: T) => string,
  now: Date = new Date(),
): (T | DayHeading)[] {
  const out: (T | DayHeading)[] = [];
  const seen = new Set<string>();
  let current: string | null = null;
  for (const row of rows) {
    const label = dayLabel(startedAt(row), now);
    if (label !== current) {
      current = label;
      // A label seen before (rows out of order) keeps a unique key.
      const key = seen.has(label) ? `day:${label}:${String(out.length)}` : `day:${label}`;
      seen.add(label);
      out.push({ kind: 'day', key, label });
    }
    out.push(row);
  }
  return out;
}

/** Whether a grouped row is a heading. */
export function isDayHeading(row: unknown): row is DayHeading {
  return (
    typeof row === 'object' &&
    row !== null &&
    (row as { kind?: unknown }).kind === 'day' &&
    typeof (row as { key?: unknown }).key === 'string'
  );
}
