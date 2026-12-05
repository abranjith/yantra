/** `firesBetween` (FEAT-073 TASK-011): every fire in a window, DST-correct. */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { FIRES_BETWEEN_CAP, firesBetween } from '../../src/scheduler/cron.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

describe('@no-llm firesBetween', () => {
  const previousTz = process.env.TZ;

  beforeAll(() => {
    // A zone with a spring-forward day: 2026-03-08 has 23 hours in New York.
    process.env.TZ = 'America/New_York';
  });

  afterAll(() => {
    if (previousTz === undefined) delete process.env.TZ;
    else process.env.TZ = previousTz;
  });

  it('gives one fire a day for a daily expression over seven days', () => {
    const from = new Date(2026, 10, 25, 9, 0);
    const fires = firesBetween('0 8 * * *', from, new Date(from.getTime() + 7 * DAY));
    expect(fires).toHaveLength(7);
    expect(fires.every((fire) => fire.getHours() === 8 && fire.getMinutes() === 0)).toBe(true);
    expect(fires[0]!.getDate()).toBe(26);
  });

  it('keeps local noon across the spring-forward day', () => {
    const from = new Date(2026, 2, 5, 13, 0);
    const fires = firesBetween('0 12 * * *', from, new Date(2026, 2, 12, 13, 0));
    expect(fires).toHaveLength(7);
    expect(fires.map((fire) => fire.getHours())).toEqual([12, 12, 12, 12, 12, 12, 12]);
    const gaps = fires.slice(1).map((fire, index) => fire.getTime() - fires[index]!.getTime());
    // Mar 7 noon to Mar 8 noon is 23 hours; every other gap is a full day.
    expect(gaps.filter((gap) => gap === 23 * HOUR)).toHaveLength(1);
    expect(gaps.filter((gap) => gap === DAY)).toHaveLength(5);
  });

  it('stops at the cap', () => {
    const from = new Date(2026, 10, 25, 0, 0);
    const to = new Date(from.getTime() + 7 * DAY);
    expect(firesBetween('* * * * *', from, to)).toHaveLength(FIRES_BETWEEN_CAP);
    expect(firesBetween('* * * * *', from, to, 3)).toHaveLength(3);
    expect(firesBetween('* * * * *', from, to, 0)).toEqual([]);
  });

  it('gives nothing for an invalid expression', () => {
    const from = new Date(2026, 10, 25);
    expect(firesBetween('not a cron', from, new Date(from.getTime() + DAY))).toEqual([]);
    expect(firesBetween('', from, new Date(from.getTime() + DAY))).toEqual([]);
  });

  it('gives nothing for an empty or reversed window, and excludes the start', () => {
    const at = new Date(2026, 10, 25, 8, 0);
    expect(firesBetween('0 8 * * *', at, at)).toEqual([]);
    expect(firesBetween('0 8 * * *', at, new Date(at.getTime() - DAY))).toEqual([]);
    const fires = firesBetween('0 8 * * *', at, new Date(at.getTime() + DAY));
    expect(fires).toHaveLength(1);
    expect(fires[0]!.getTime()).toBe(at.getTime() + DAY);
  });
});
