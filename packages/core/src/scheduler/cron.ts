/**
 * Cron helpers — a thin wrapper over `croner` (FEAT-021, plan §3).
 *
 * All cron parsing, validation, and next-fire computation is delegated to
 * `croner` (chosen for TS-native types and DST correctness). This module is the
 * single seam the rest of the scheduler talks to, so croner stays behind one
 * import and next-fire logic is testable with a fixed clock.
 *
 * Timezone is the host's local zone (feature spec §2), stored implicitly — a
 * schedule fires on the machine that registered it.
 */

import { Cron } from 'croner';

/** Result of {@link validateCron}. */
export type CronValidation =
  { readonly ok: true } | { readonly ok: false; readonly reason: string };

/**
 * Validates a cron expression by attempting to parse it with croner.
 *
 * @param expr - The cron expression to validate (5- or 6-field).
 * @returns `{ ok: true }` when parseable, else `{ ok: false, reason }`.
 *
 * @example
 * validateCron('*\/5 * * * *'); // { ok: true }
 * validateCron('not a cron');   // { ok: false, reason: '...' }
 */
export function validateCron(expr: string): CronValidation {
  const trimmed = expr.trim();
  if (trimmed.length === 0) {
    return { ok: false, reason: 'cron expression is empty' };
  }
  try {
    // Construct without scheduling a callback so no timer is created; `paused`
    // keeps croner from arming an internal job.
    new Cron(trimmed, { paused: true });
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Computes the next fire time strictly after `from` for a cron expression.
 *
 * @param expr - A cron expression already known to be valid.
 * @param from - The reference instant (defaults to now). The result is the
 *   first scheduled time strictly greater than `from`.
 * @returns The next fire `Date`, or null when the expression never fires again
 *   (e.g. a one-shot cron whose only time is in the past).
 * @throws {Error} When `expr` is not a valid cron expression.
 */
export function nextFire(expr: string, from: Date = new Date()): Date | null {
  const cron = new Cron(expr.trim(), { paused: true });
  return cron.nextRun(from);
}

/**
 * Computes the next fire time as an ISO string, or null.
 *
 * Convenience wrapper over {@link nextFire} for persisting the advisory
 * `next_fire_at` cache column.
 */
export function nextFireIso(expr: string, from: Date = new Date()): string | null {
  const next = nextFire(expr, from);
  return next === null ? null : next.toISOString();
}

/** The most fires {@link firesBetween} returns unless asked for fewer. */
export const FIRES_BETWEEN_CAP = 50;

/**
 * Every fire time strictly after `from` and at or before `to`, in order
 * (FEAT-073 TASK-011: the Schedules page's "Next 7 days").
 *
 * Iterates croner's `nextRun`, so daylight-saving changes in the host's zone
 * are handled as the daemon handles them.
 *
 * @param expr - A cron expression; an invalid one gives `[]`.
 * @param from - The window's start (exclusive).
 * @param to - The window's end (inclusive); `to <= from` gives `[]`.
 * @param cap - The most fires to return (default 50).
 */
export function firesBetween(
  expr: string,
  from: Date,
  to: Date,
  cap: number = FIRES_BETWEEN_CAP,
): Date[] {
  if (to.getTime() <= from.getTime() || cap <= 0) return [];
  let cron: Cron;
  try {
    cron = new Cron(expr.trim(), { paused: true });
  } catch {
    return [];
  }
  const fires: Date[] = [];
  let cursor = from;
  while (fires.length < cap) {
    const next = cron.nextRun(cursor);
    if (next === null || next.getTime() > to.getTime()) break;
    fires.push(next);
    cursor = next;
  }
  return fires;
}

/** The most fires {@link firesPerLocalDay} counts on one day; a full day reads as this. */
export const FIRES_PER_DAY_CAP = 100;

/** How many times a schedule fires on one local calendar day. */
export interface DayFireCount {
  /** The host's local day, `YYYY-MM-DD`. */
  readonly date: string;
  /** Fires that day, at most {@link FIRES_PER_DAY_CAP} (the cap means that many or more). */
  readonly count: number;
}

function localDate(time: Date): string {
  const month = String(time.getMonth() + 1).padStart(2, '0');
  const day = String(time.getDate()).padStart(2, '0');
  return `${String(time.getFullYear())}-${month}-${day}`;
}

/**
 * How many times `expr` fires on each of `days` local calendar days, starting
 * with the day of `from` and counting only fires strictly after `from` on that
 * first day (FEAT-073 review REV-004). The Schedules page's "Next 7 days"
 * shows a schedule that fires many times a day as one entry per day, which
 * {@link firesBetween}'s overall cap cannot describe beyond its first days.
 *
 * Each day stops counting at `cap` and moves on to the next local midnight,
 * so the work is bounded by `days * cap` cron steps whatever the expression.
 * Days are the host's local days, so a daylight-saving change never splits
 * or merges one.
 *
 * @param expr - A cron expression; an invalid one gives `[]`.
 * @param from - The window's start (exclusive).
 * @param days - How many local days to count (default 7).
 * @param cap - The most fires counted on one day (default 100).
 */
export function firesPerLocalDay(
  expr: string,
  from: Date,
  days = 7,
  cap: number = FIRES_PER_DAY_CAP,
): DayFireCount[] {
  if (days <= 0 || cap <= 0) return [];
  let cron: Cron;
  try {
    cron = new Cron(expr.trim(), { paused: true });
  } catch {
    return [];
  }
  const counts: DayFireCount[] = [];
  for (let index = 0; index < days; index += 1) {
    const start = new Date(from.getFullYear(), from.getMonth(), from.getDate() + index);
    const end = new Date(from.getFullYear(), from.getMonth(), from.getDate() + index + 1);
    // Day 0 counts after `from`; a later day also counts a fire at its own midnight.
    let cursor = index === 0 ? from : new Date(start.getTime() - 1);
    let count = 0;
    while (count < cap) {
      const next = cron.nextRun(cursor);
      if (next === null || next.getTime() >= end.getTime()) break;
      count += 1;
      cursor = next;
    }
    counts.push({ date: localDate(start), count });
  }
  return counts;
}
