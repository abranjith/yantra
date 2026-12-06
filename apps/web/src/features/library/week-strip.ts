/**
 * The Schedules page's "Next 7 days" (FEAT-073 TASK-011, Interface Study 02
 * `Library-schedules`): today and the six days after it, in the viewer's
 * time zone, each with the fires that land on it.
 *
 * - **Coming up**: a schedule's `upcoming` fires.
 * - **Ran**: today's `lastFireAt`.
 * - **Waiting for you**: today's `lastFireAt` when the fire is parked on a
 *   confirmation. Waiting wins over ran for the same fire.
 * - **Repeats** (review REV-004): a schedule that fires more than
 *   {@link FREQUENT_PER_DAY} times on some day is one entry per day with fires
 *   ("Every hour · 24×", from `upcomingDays`), never a column of single fires.
 *   `upcoming` stops at 50, which an hourly schedule reaches on day three.
 */

import type { ScheduleRow } from '@yantra/protocol';

import { describeCron } from './cron-words.js';

/** How one fire stands. */
export type FireState = 'ran' | 'waiting' | 'coming';

/** One fire in a day's column. */
export interface StripFire {
  readonly scheduleId: string;
  readonly workflowName: string;
  readonly at: Date;
  readonly state: FireState;
}

/**
 * A schedule that fires too often to list fire by fire, as one entry for the
 * day: "Every hour · 24×" (FEAT-073 review REV-004).
 */
export interface StripRepeat {
  readonly scheduleId: string;
  readonly workflowName: string;
  /** The cadence in words (`describeCron`). */
  readonly cadence: string;
  /** Fires still to come that day. */
  readonly count: number;
  /** The count reached the CLI's per-day cap: there are at least that many. */
  readonly atLeast: boolean;
}

/** One day's column. */
export interface StripDay {
  /** The local day, `YYYY-MM-DD`. */
  readonly key: string;
  readonly date: Date;
  readonly today: boolean;
  readonly fires: readonly StripFire[];
  /** Frequent schedules, one entry each, after the timed fires. */
  readonly repeats: readonly StripRepeat[];
}

/** How many days the strip shows. */
export const STRIP_DAYS = 7;

/** More fires than this on one day and a schedule is drawn as one entry for the day. */
export const FREQUENT_PER_DAY = 3;

/** The CLI's caps: `upcoming` holds at most 50 fires, a day's count at most 100. */
const UPCOMING_CAP = 50;
const DAY_COUNT_CAP = 100;

/** Fires per local day for `row`: the CLI's counts, else counted from `upcoming`. */
function dayCounts(row: ScheduleRow): ReadonlyMap<string, number> {
  if (row.upcomingDays !== undefined) {
    return new Map(row.upcomingDays.map((day) => [day.date, day.count]));
  }
  // An older CLI without `upcomingDays`: count what `upcoming` lists.
  const counts = new Map<string, number>();
  for (const iso of row.upcoming ?? []) {
    const at = parsed(iso);
    if (at !== null) counts.set(localDayKey(at), (counts.get(localDayKey(at)) ?? 0) + 1);
  }
  return counts;
}

/**
 * Whether `row` is drawn as one entry per day: some day has more than
 * {@link FREQUENT_PER_DAY} fires, or `upcoming` stopped at its cap (it then
 * cannot say what the later days hold).
 */
export function isFrequent(row: ScheduleRow): boolean {
  if ((row.upcoming?.length ?? 0) >= UPCOMING_CAP) return true;
  return [...dayCounts(row).values()].some((count) => count > FREQUENT_PER_DAY);
}

/** A repeat's words: "Every hour · 24×", or "· 100+×" at the cap. */
export function repeatWords(repeat: Pick<StripRepeat, 'cadence' | 'count' | 'atLeast'>): string {
  return `${repeat.cadence} · ${String(repeat.count)}${repeat.atLeast ? '+' : ''}×`;
}

const PRECEDENCE: Readonly<Record<FireState, number>> = { waiting: 3, ran: 2, coming: 1 };

/** A date's local day, `YYYY-MM-DD`. */
export function localDayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${String(date.getFullYear())}-${month}-${day}`;
}

function parsed(iso: string | null | undefined): Date | null {
  if (iso === null || iso === undefined) return null;
  const time = Date.parse(iso);
  return Number.isNaN(time) ? null : new Date(time);
}

/** See the module comment. */
export function weekStrip(rows: readonly ScheduleRow[], now: Date = new Date()): StripDay[] {
  const days = Array.from({ length: STRIP_DAYS }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + index);
    return { key: localDayKey(date), date, today: index === 0 };
  });
  const byDay = new Map<string, Map<string, StripFire>>(days.map((day) => [day.key, new Map()]));
  const todayKey = days[0]!.key;

  const add = (fire: StripFire): void => {
    const column = byDay.get(localDayKey(fire.at));
    if (column === undefined) return;
    const id = `${fire.scheduleId}@${String(fire.at.getTime())}`;
    const existing = column.get(id);
    if (existing === undefined || PRECEDENCE[fire.state] > PRECEDENCE[existing.state]) {
      column.set(id, fire);
    }
  };

  const repeats = new Map<string, StripRepeat[]>(days.map((day) => [day.key, []]));

  for (const row of rows) {
    if (isFrequent(row)) {
      const cadence = describeCron(row.cronExpr);
      for (const [key, count] of dayCounts(row)) {
        if (count <= 0) continue;
        repeats.get(key)?.push({
          scheduleId: row.id,
          workflowName: row.workflowName,
          cadence,
          count,
          atLeast: row.upcomingDays !== undefined && count >= DAY_COUNT_CAP,
        });
      }
    } else {
      for (const iso of row.upcoming ?? []) {
        const at = parsed(iso);
        if (at !== null) {
          add({ scheduleId: row.id, workflowName: row.workflowName, at, state: 'coming' });
        }
      }
    }
    const last = parsed(row.lastFireAt);
    if (last !== null && localDayKey(last) === todayKey) {
      add({
        scheduleId: row.id,
        workflowName: row.workflowName,
        at: last,
        state: row.pendingConfirmation ? 'waiting' : 'ran',
      });
    }
  }

  return days.map((day) => ({
    ...day,
    fires: [...(byDay.get(day.key)?.values() ?? [])].sort(
      (a, b) => a.at.getTime() - b.at.getTime() || a.workflowName.localeCompare(b.workflowName),
    ),
    repeats: [...(repeats.get(day.key) ?? [])].sort((a, b) =>
      a.workflowName.localeCompare(b.workflowName),
    ),
  }));
}

const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const DAY_MONTH = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

/** A column's name: "Today", else the short weekday. */
export function dayName(day: Pick<StripDay, 'date' | 'today'>): string {
  return day.today ? 'Today' : WEEKDAY.format(day.date);
}

/** A column's date: the day and month on the first column and the 1st, else the day number. */
export function dayDate(day: Pick<StripDay, 'date' | 'today'>): string {
  return day.today || day.date.getDate() === 1
    ? DAY_MONTH.format(day.date)
    : String(day.date.getDate());
}
