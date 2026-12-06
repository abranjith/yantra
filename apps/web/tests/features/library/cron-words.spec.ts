/** `describeCron` (FEAT-073 TASK-009): a cron expression the way Library writes it. */

import { describe, expect, it } from 'vitest';

import {
  CUSTOM_SCHEDULE,
  describeCron,
  ordinal,
} from '../../../src/features/library/cron-words.js';

const CASES: readonly (readonly [string, string])[] = [
  ['* * * * *', 'Every minute'],
  ['*/15 * * * *', 'Every 15 minutes'],
  ['0 * * * *', 'Every hour'],
  ['0 */6 * * *', 'Every 6 hours'],
  ['30 */2 * * *', 'Every 2 hours, at :30'],
  ['0 8 * * *', 'Daily at 08:00'],
  ['5 21 * * *', 'Daily at 21:05'],
  ['30 7 * * 1', 'Weekly on Monday, 07:30'],
  ['0 9 * * mon,thu', 'Weekly on Monday and Thursday, 09:00'],
  ['0 9 * * 1,3,5', 'Weekly on Monday, Wednesday and Friday, 09:00'],
  ['0 10 * * 0', 'Weekly on Sunday, 10:00'],
  ['0 7 * * 1-5', 'Weekdays at 07:00'],
  ['0 9 25 * *', 'Monthly on the 25th, 09:00'],
  ['0 9 1 * *', 'Monthly on the 1st, 09:00'],
  ['0 9 1 1 *', CUSTOM_SCHEDULE],
];

describe('@no-llm describeCron', () => {
  it.each(CASES)('%s reads "%s"', (expression, words) => {
    expect(describeCron(expression)).toBe(words);
  });

  it('falls back for shapes it does not describe', () => {
    for (const expression of ['', '0 8 * *', '0 25 * * *', '0 8 15 * 1', '0 8 * * 1/2', '@daily']) {
      expect(describeCron(expression)).toBe(CUSTOM_SCHEDULE);
    }
  });

  it('reads every day of the week as daily', () => {
    expect(describeCron('0 8 * * 0-6')).toBe('Daily at 08:00');
  });

  it('writes ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '23rd',
      '31st',
    ]);
  });
});
