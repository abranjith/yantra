/**
 * `firesPerLocalDay` (FEAT-073 review REV-004): fires per local day for the
 * Schedules page's "Next 7 days", bounded per day and DST-correct.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { FIRES_PER_DAY_CAP, firesBetween, firesPerLocalDay } from '../../src/scheduler/cron.js';

describe('@no-llm firesPerLocalDay', () => {
  const previousTz = process.env.TZ;

  beforeAll(() => {
    // 2026-03-08 has 23 hours in New York (spring forward).
    process.env.TZ = 'America/New_York';
  });

  afterAll(() => {
    if (previousTz === undefined) delete process.env.TZ;
    else process.env.TZ = previousTz;
  });

  it('names seven local days, starting today', () => {
    const counts = firesPerLocalDay('0 8 * * *', new Date(2026, 10, 25, 9, 0));
    expect(counts.map((day) => day.date)).toEqual([
      '2026-11-25',
      '2026-11-26',
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
    ]);
  });

  it('counts today only after the start: a daily 08:00 seen at 09:00 has none left today', () => {
    const counts = firesPerLocalDay('0 8 * * *', new Date(2026, 10, 25, 9, 0));
    expect(counts.map((day) => day.count)).toEqual([0, 1, 1, 1, 1, 1, 1]);
    const early = firesPerLocalDay('0 8 * * *', new Date(2026, 10, 25, 7, 0));
    expect(early[0]!.count).toBe(1);
  });

  it('covers all seven days for an hourly schedule, past firesBetween’s cap', () => {
    const from = new Date(2026, 10, 25, 0, 0);
    const counts = firesPerLocalDay('0 * * * *', from);
    expect(counts.map((day) => day.count)).toEqual([23, 24, 24, 24, 24, 24, 24]);
    // The overall list stops partway through day 3, which is what REV-004 found.
    const listed = firesBetween('0 * * * *', from, new Date(2026, 11, 2, 0, 0));
    expect(listed).toHaveLength(50);
    expect(listed.at(-1)!.getDate()).toBe(27);
  });

  it('keeps weekday-only frequent schedules off the weekend', () => {
    // Wed 2026-11-25 … Tue 2026-12-01; Sat 28 and Sun 29 have no fires.
    const counts = firesPerLocalDay('*/30 9-10 * * 1-5', new Date(2026, 10, 25, 0, 0));
    expect(counts.map((day) => day.count)).toEqual([4, 4, 4, 0, 0, 4, 4]);
  });

  it('stops each day at the cap and still counts the following days', () => {
    const counts = firesPerLocalDay('* * * * *', new Date(2026, 10, 25, 0, 0));
    expect(counts).toHaveLength(7);
    expect(counts.every((day) => day.count === FIRES_PER_DAY_CAP)).toBe(true);
    expect(firesPerLocalDay('* * * * *', new Date(2026, 10, 25, 0, 0), 2, 5)).toEqual([
      { date: '2026-11-25', count: 5 },
      { date: '2026-11-26', count: 5 },
    ]);
  });

  it('counts the hours a spring-forward day really has', () => {
    const counts = firesPerLocalDay('0 * * * *', new Date(2026, 2, 7, 0, 0), 3);
    expect(counts).toEqual([
      { date: '2026-03-07', count: 23 },
      { date: '2026-03-08', count: 23 },
      { date: '2026-03-09', count: 24 },
    ]);
  });

  it('counts a fire at local midnight on its own day', () => {
    const counts = firesPerLocalDay('0 0 * * *', new Date(2026, 10, 25, 12, 0), 3);
    expect(counts.map((day) => day.count)).toEqual([0, 1, 1]);
  });

  it('gives nothing for an invalid expression, no days or no cap', () => {
    const from = new Date(2026, 10, 25);
    expect(firesPerLocalDay('not a cron', from)).toEqual([]);
    expect(firesPerLocalDay('', from)).toEqual([]);
    expect(firesPerLocalDay('0 8 * * *', from, 0)).toEqual([]);
    expect(firesPerLocalDay('0 8 * * *', from, 7, 0)).toEqual([]);
  });
});
