/** The "Next 7 days" strip (FEAT-073 TASK-011): local-day buckets and fire states. */

import type { ScheduleRow } from '@yantra/protocol';
import { describe, expect, it } from 'vitest';

import {
  dayDate,
  dayName,
  localDayKey,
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
