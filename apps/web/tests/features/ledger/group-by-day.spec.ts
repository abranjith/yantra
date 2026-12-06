/**
 * Day groups for the Ledger (FEAT-073 TASK-006).
 *
 * Times are built from local components (`new Date(y, m, d, h, …)`), so the
 * tests hold in any time zone the suite runs in.
 */

import { describe, expect, it } from 'vitest';

import {
  dayLabel,
  groupByDay,
  isDayHeading,
  localDay,
} from '../../../src/features/ledger/group-by-day.js';

/** Thursday 26 November 2026, 15:00 local. */
const NOW = new Date(2026, 10, 26, 15, 0, 0);

function at(month: number, day: number, hours = 12, minutes = 0, year = 2026): string {
  return new Date(year, month, day, hours, minutes, 0).toISOString();
}

interface Row {
  readonly id: string;
  readonly startedAt: string;
}

function labels(rows: readonly (Row | { kind: 'day'; label: string })[]): string[] {
  return rows.map((row) => ('kind' in row ? `# ${row.label}` : row.id));
}

describe('@no-llm day labels', () => {
  it('says Today and Yesterday across local midnight', () => {
    expect(dayLabel(at(10, 26, 0, 0), NOW)).toBe('Today');
    expect(dayLabel(at(10, 26, 14, 59), NOW)).toBe('Today');
    expect(dayLabel(at(10, 25, 23, 59), NOW)).toBe('Yesterday');
    expect(dayLabel(at(10, 25, 0, 0), NOW)).toBe('Yesterday');
  });

  it('groups the rest of the ISO week as Earlier this week', () => {
    // Monday 23 is in the same ISO week as Thursday 26; Sunday 22 is not.
    expect(dayLabel(at(10, 24), NOW)).toBe('Earlier this week');
    expect(dayLabel(at(10, 23, 0, 1), NOW)).toBe('Earlier this week');
    expect(dayLabel(at(10, 22, 23, 0), NOW)).not.toBe('Earlier this week');
  });

  it('names older days by month and day, with the year when it differs', () => {
    expect(dayLabel(at(10, 20), NOW)).toMatch(/20/u);
    expect(dayLabel(at(10, 20), NOW)).not.toMatch(/2026/u);
    expect(dayLabel(at(10, 20, 12, 0, 2025), NOW)).toMatch(/2025/u);
  });

  it('on a Monday, has no Earlier this week before Yesterday', () => {
    const monday = new Date(2026, 10, 23, 9, 0, 0);

    expect(dayLabel(at(10, 22, 18), monday)).toBe('Yesterday');
    expect(dayLabel(at(10, 21, 18), monday)).not.toBe('Earlier this week');
  });

  it('keeps one day whole across a daylight-saving change', () => {
    // Clocks change on a Sunday in many zones; every hour of that local day is one group.
    const sunday = new Date(2026, 2, 29, 23, 0, 0);
    const hours = [0, 1, 2, 3, 4, 12, 23].map((hour) => new Date(2026, 2, 29, hour, 30, 0));

    expect(new Set(hours.map((time) => localDay(time)))).toEqual(new Set(['2026-03-29']));
    expect(new Set(hours.map((time) => dayLabel(time.toISOString(), sunday)))).toEqual(
      new Set(['Today']),
    );
  });

  it('says so for a time it cannot read', () => {
    expect(dayLabel('not a time', NOW)).toBe('Unknown day');
  });
});

describe('@no-llm grouping', () => {
  const rows: Row[] = [
    { id: 'a', startedAt: at(10, 26, 14) },
    { id: 'b', startedAt: at(10, 26, 9) },
    { id: 'c', startedAt: at(10, 25, 18) },
    { id: 'd', startedAt: at(10, 24, 10) },
    { id: 'e', startedAt: at(10, 23, 8) },
    { id: 'f', startedAt: at(10, 20, 8) },
  ];

  it('puts one heading before each group', () => {
    const grouped = groupByDay(rows, (row) => row.startedAt, NOW);

    expect(labels(grouped as never).slice(0, 7)).toEqual([
      '# Today',
      'a',
      'b',
      '# Yesterday',
      'c',
      '# Earlier this week',
      'd',
    ]);
    expect(grouped.filter(isDayHeading)).toHaveLength(4);
  });

  it('continues a group across cursor pages without a second heading', () => {
    const firstPage = rows.slice(0, 1);
    const both = groupByDay([...firstPage, ...rows.slice(1, 2)], (row) => row.startedAt, NOW);

    expect(labels(both as never)).toEqual(['# Today', 'a', 'b']);
  });

  it('gives headings stable keys', () => {
    const grouped = groupByDay(rows, (row) => row.startedAt, NOW);

    expect(grouped.filter(isDayHeading).map((heading) => heading.key)).toContain('day:Today');
    const keys = grouped.filter(isDayHeading).map((heading) => heading.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('keeps keys unique when rows come back out of order', () => {
    const shuffled = [rows[0]!, rows[2]!, rows[1]!];
    const grouped = groupByDay(shuffled, (row) => row.startedAt, NOW);
    const keys = grouped.filter(isDayHeading).map((heading) => heading.key);

    expect(new Set(keys).size).toBe(keys.length);
  });

  it('returns nothing for no rows', () => {
    expect(groupByDay([], (row: Row) => row.startedAt, NOW)).toEqual([]);
  });

  it('tells a heading from a run row', () => {
    expect(isDayHeading({ kind: 'day', key: 'day:Today', label: 'Today' })).toBe(true);
    expect(isDayHeading({ kind: 'run', runId: 'x' })).toBe(false);
    expect(isDayHeading(null)).toBe(false);
  });
});
