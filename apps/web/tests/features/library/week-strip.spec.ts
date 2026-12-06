/** The "Next 7 days" strip (FEAT-073 TASK-011): local-day buckets and fire states. */

import type { ScheduleRow } from '@yantra/protocol';
import { describe, expect, it } from 'vitest';

import {
  dayDate,
  dayName,
  isFrequent,
  localDayKey,
  repeatWords,
  STRIP_DAYS,
  weekStrip,
} from '../../../src/features/library/week-strip.js';

function at(day: number, hour: number, minute = 0): Date {
  return new Date(2026, 10, day, hour, minute);
}

function row(overrides: Partial<ScheduleRow>): ScheduleRow {
  return {
    id: 'sch-a',
    workflowName: 'price-watch-orbit',
    cronExpr: '0 8 * * *',
    params: {},
    notifyTarget: 'desktop',
    onConfirm: 'pause-and-notify',
    enabled: true,
    createdAt: at(20, 8).toISOString(),
    lastFireAt: null,
    nextFireAt: null,
    pendingConfirmation: false,
    upcoming: [],
    ...overrides,
  };
}

const NOW = at(25, 10, 30);

describe('@no-llm weekStrip', () => {
  it('shows today and the six days after it, today first', () => {
    const days = weekStrip([], NOW);
    expect(days).toHaveLength(STRIP_DAYS);
    expect(days.map((day) => day.today)).toEqual([true, false, false, false, false, false, false]);
    expect(days[0]!.key).toBe('2026-11-25');
    expect(days[6]!.key).toBe('2026-12-01');
  });

  it('buckets upcoming fires by local day, in time order, and drops fires past the week', () => {
    const days = weekStrip(
      [
        row({
          upcoming: [at(26, 8), at(27, 8), at(2 + 30, 8)].map((date) => date.toISOString()),
        }),
        row({
          id: 'sch-b',
          workflowName: 'renew-library-books',
          upcoming: [at(26, 7, 30).toISOString(), at(26, 23, 59).toISOString()],
        }),
      ],
      NOW,
    );
    const thursday = days.find((day) => day.key === '2026-11-26')!;
    expect(
      thursday.fires.map((fire) => `${fire.workflowName}@${String(fire.at.getHours())}`),
    ).toEqual(['renew-library-books@7', 'price-watch-orbit@8', 'renew-library-books@23']);
    expect(thursday.fires.every((fire) => fire.state === 'coming')).toBe(true);
    expect(days.flatMap((day) => day.fires)).toHaveLength(4);
  });

  it('marks today’s fire as ran, or waiting when it is parked', () => {
    const days = weekStrip(
      [
        row({ lastFireAt: at(25, 8).toISOString() }),
        row({
          id: 'sch-b',
          workflowName: 'monthly-bills',
          lastFireAt: at(25, 9).toISOString(),
          pendingConfirmation: true,
        }),
        row({ id: 'sch-c', workflowName: 'old', lastFireAt: at(24, 9).toISOString() }),
      ],
      NOW,
    );
    expect(days[0]!.fires.map((fire) => [fire.workflowName, fire.state])).toEqual([
      ['price-watch-orbit', 'ran'],
      ['monthly-bills', 'waiting'],
    ]);
  });

  it('lets waiting win over ran and coming for the same fire', () => {
    const fire = at(25, 11).toISOString();
    const days = weekStrip(
      [row({ upcoming: [fire], lastFireAt: fire, pendingConfirmation: true })],
      NOW,
    );
    expect(days[0]!.fires).toHaveLength(1);
    expect(days[0]!.fires[0]!.state).toBe('waiting');
  });

  it('skips dates it cannot read', () => {
    const days = weekStrip([row({ upcoming: ['not a date'], lastFireAt: 'nope' })], NOW);
    expect(days.flatMap((day) => day.fires)).toEqual([]);
  });

  it('names the columns', () => {
    const days = weekStrip([], NOW);
    expect(dayName(days[0]!)).toBe('Today');
    expect(dayName(days[1]!)).not.toBe('Today');
    expect(dayDate(days[1]!)).toBe('26');
    // The first column and the 1st carry their month.
    expect(dayDate(days[0]!)).not.toBe('25');
    expect(dayDate(days[6]!)).not.toBe('1');
    expect(localDayKey(at(5, 0))).toBe('2026-11-05');
  });
});

describe('@no-llm weekStrip repeats (REV-004)', () => {
  const KEYS = [
    '2026-11-25',
    '2026-11-26',
    '2026-11-27',
    '2026-11-28',
    '2026-11-29',
    '2026-11-30',
    '2026-12-01',
  ];
  /** The CLI's 50-fire cap for an hourly schedule from 10:30 on the 25th. */
  const HOURLY_UPCOMING = Array.from({ length: 50 }, (_, index) =>
    new Date(2026, 10, 25, 11 + index).toISOString(),
  );
  const hourly = (overrides: Partial<ScheduleRow> = {}): ScheduleRow =>
    row({
      id: 'sch-h',
      workflowName: 'inbox-sweep',
      cronExpr: '0 * * * *',
      upcoming: HOURLY_UPCOMING,
      upcomingDays: KEYS.map((date, index) => ({ date, count: index === 0 ? 13 : 24 })),
      ...overrides,
    });

  it('draws an hourly schedule as one entry on each of the seven days, past the 50-fire cap', () => {
    const days = weekStrip([hourly()], NOW);
    expect(days.flatMap((day) => day.fires)).toEqual([]);
    expect(days.map((day) => day.repeats.map((repeat) => repeat.count))).toEqual([
      [13],
      [24],
      [24],
      [24],
      [24],
      [24],
      [24],
    ]);
    const first = days[0]!.repeats[0]!;
    expect(first).toMatchObject({
      scheduleId: 'sch-h',
      workflowName: 'inbox-sweep',
      cadence: 'Every hour',
      atLeast: false,
    });
    expect(repeatWords(first)).toBe('Every hour · 13×');
  });

  it('leaves days without fires empty (a weekday-only schedule on the weekend)', () => {
    const counts = [4, 4, 4, 0, 0, 4, 4];
    const days = weekStrip(
      [
        hourly({
          cronExpr: '*/30 9-10 * * 1-5',
          upcoming: [],
          upcomingDays: KEYS.map((date, index) => ({ date, count: counts[index]! })),
        }),
      ],
      NOW,
    );
    expect(days.map((day) => day.repeats.length)).toEqual([1, 1, 1, 0, 0, 1, 1]);
  });

  it('marks a day at the per-day cap as "at least"', () => {
    const days = weekStrip(
      [
        hourly({
          cronExpr: '* * * * *',
          upcomingDays: KEYS.map((date) => ({ date, count: 100 })),
        }),
      ],
      NOW,
    );
    const repeat = days[3]!.repeats[0]!;
    expect(repeat.atLeast).toBe(true);
    expect(repeatWords(repeat)).toBe('Every minute · 100+×');
  });

  it('keeps an infrequent schedule fire by fire', () => {
    const daily = row({
      upcoming: [at(26, 8).toISOString()],
      upcomingDays: KEYS.map((date, index) => ({ date, count: index === 0 ? 0 : 1 })),
    });
    expect(isFrequent(daily)).toBe(false);
    const days = weekStrip([daily], NOW);
    expect(days[1]!.fires.map((fire) => fire.workflowName)).toEqual(['price-watch-orbit']);
    expect(days.flatMap((day) => day.repeats)).toEqual([]);
  });

  it('treats more than three fires on one day as frequent', () => {
    const fourADay = (count: number): ScheduleRow =>
      row({ upcomingDays: [{ date: KEYS[1]!, count }] });
    expect(isFrequent(fourADay(3))).toBe(false);
    expect(isFrequent(fourADay(4))).toBe(true);
  });

  it('falls back to counting upcoming when the CLI sends no upcomingDays', () => {
    const days = weekStrip([hourly({ upcomingDays: undefined })], NOW);
    expect(days.flatMap((day) => day.fires)).toEqual([]);
    // 50 hourly fires from 11:00 on the 25th: 13 today, 24 tomorrow, 13 on the 27th.
    expect(days.map((day) => day.repeats[0]?.count ?? 0)).toEqual([13, 24, 13, 0, 0, 0, 0]);
    expect(days.flatMap((day) => day.repeats).every((repeat) => !repeat.atLeast)).toBe(true);
    // Four fires on one day is frequent even below the cap.
    const four = row({
      upcoming: [9, 10, 11, 12].map((hour) => at(26, hour).toISOString()),
    });
    expect(isFrequent(four)).toBe(true);
  });

  it("still shows today's fire as ran or waiting beside the repeat", () => {
    const days = weekStrip(
      [hourly({ lastFireAt: at(25, 10).toISOString(), pendingConfirmation: true })],
      NOW,
    );
    expect(days[0]!.fires.map((fire) => fire.state)).toEqual(['waiting']);
    expect(days[0]!.repeats).toHaveLength(1);
  });

  it('orders repeats by workflow name and ignores days outside the strip', () => {
    const days = weekStrip(
      [
        hourly({ id: 'sch-z', workflowName: 'zebra' }),
        hourly({
          upcomingDays: [
            { date: '2026-11-24', count: 24 },
            { date: KEYS[0]!, count: 13 },
          ],
        }),
      ],
      NOW,
    );
    expect(days[0]!.repeats.map((repeat) => repeat.workflowName)).toEqual(['inbox-sweep', 'zebra']);
    expect(days[1]!.repeats.map((repeat) => repeat.workflowName)).toEqual(['zebra']);
  });
});
