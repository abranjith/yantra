/**
 * The Schedules page's "Next 7 days" (FEAT-073 TASK-011, Interface Study 02
 * `Library-schedules`): today and the six days after it, in the viewer's
 * time zone, each with the fires that land on it.
 *
 * - **Coming up**: a schedule's `upcoming` fires.
 * - **Ran**: today's `lastFireAt`.
 * - **Waiting for you**: today's `lastFireAt` when the fire is parked on a
 *   confirmation. Waiting wins over ran for the same fire.
 */

import type { ScheduleRow } from '@yantra/protocol';

/** How one fire stands. */
export type FireState = 'ran' | 'waiting' | 'coming';

/** One fire in a day's column. */
export interface StripFire {
  readonly scheduleId: string;
  readonly workflowName: string;
  readonly at: Date;
  readonly state: FireState;
}

/** One day's column. */
export interface StripDay {
  /** The local day, `YYYY-MM-DD`. */
  readonly key: string;
  readonly date: Date;
  readonly today: boolean;
  readonly fires: readonly StripFire[];
}

/** How many days the strip shows. */
export const STRIP_DAYS = 7;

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

  for (const row of rows) {
    for (const iso of row.upcoming ?? []) {
      const at = parsed(iso);
      if (at !== null) {
        add({ scheduleId: row.id, workflowName: row.workflowName, at, state: 'coming' });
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
