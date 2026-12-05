/**
 * A cron expression in words (FEAT-073 TASK-009), the way Interface Study 02
 * `Library` writes a schedule: "Daily at 08:00", "Weekly on Monday, 07:30",
 * "Monthly on the 25th, 09:00". Times are 24 h. Anything outside the plain
 * shapes reads "Custom schedule"; the exact expression is still shown where
 * the schedule itself is listed.
 */

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_ABBREVIATIONS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const NUMBER = /^\d{1,2}$/u;
const STEP = /^\*\/(\d{1,2})$/u;

/** The words for an expression nothing below describes. */
export const CUSTOM_SCHEDULE = 'Custom schedule';

function inRange(text: string, low: number, high: number): number | null {
  if (!NUMBER.test(text)) return null;
  const value = Number(text);
  return value >= low && value <= high ? value : null;
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

/** "1st", "2nd", "3rd", "4th", "11th", "22nd". */
export function ordinal(value: number): string {
  const lastTwo = value % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${String(value)}th`;
  switch (value % 10) {
    case 1:
      return `${String(value)}st`;
    case 2:
      return `${String(value)}nd`;
    case 3:
      return `${String(value)}rd`;
    default:
      return `${String(value)}th`;
  }
}

/** One day-of-week field item (0–7 or a three-letter name) as a day index 0–6. */
function weekday(text: string): number | null {
  const named = DAY_ABBREVIATIONS.indexOf(text.toLowerCase());
  if (named !== -1) return named;
  const value = inRange(text, 0, 7);
  return value === null ? null : value % 7;
}

/** The day-of-week field as day indexes, or null when it is not a plain list or range. */
function weekdays(field: string): number[] | null {
  const days: number[] = [];
  for (const part of field.split(',')) {
    const range = part.split('-');
    if (range.length === 2) {
      const from = weekday(range[0] ?? '');
      const to = weekday(range[1] ?? '');
      if (from === null || to === null || from > to) return null;
      for (let day = from; day <= to; day += 1) days.push(day);
    } else {
      const day = weekday(part);
      if (day === null) return null;
      days.push(day);
    }
  }
  return [...new Set(days)].sort((a, b) => a - b);
}

/** "Monday", "Monday and Thursday", "Monday, Wednesday and Friday". */
function dayList(days: readonly number[]): string {
  const names = days.map((day) => DAY_NAMES[day] ?? '');
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`;
}

const MONDAY_TO_FRIDAY = '1,2,3,4,5';

/** See the module comment. */
export function describeCron(expression: string): string {
  const fields = expression.trim().split(/\s+/u);
  if (fields.length !== 5) return CUSTOM_SCHEDULE;
  const [minuteField, hourField, dayField, monthField, weekdayField] = fields as [
    string,
    string,
    string,
    string,
    string,
  ];
  if (monthField !== '*') return CUSTOM_SCHEDULE;

  // Every N minutes.
  if (hourField === '*' && dayField === '*' && weekdayField === '*') {
    if (minuteField === '*') return 'Every minute';
    const step = STEP.exec(minuteField);
    const every = step === null ? null : inRange(step[1] ?? '', 1, 59);
    if (every !== null) return every === 1 ? 'Every minute' : `Every ${String(every)} minutes`;
    const minute = inRange(minuteField, 0, 59);
    if (minute === 0) return 'Every hour';
    return CUSTOM_SCHEDULE;
  }

  const minute = inRange(minuteField, 0, 59);
  if (minute === null) return CUSTOM_SCHEDULE;

  // Every N hours.
  const hourStep = STEP.exec(hourField);
  if (hourStep !== null) {
    const every = inRange(hourStep[1] ?? '', 1, 23);
    if (every === null || dayField !== '*' || weekdayField !== '*') return CUSTOM_SCHEDULE;
    const words = every === 1 ? 'Every hour' : `Every ${String(every)} hours`;
    return minute === 0 ? words : `${words}, at :${twoDigits(minute)}`;
  }

  const hour = inRange(hourField, 0, 23);
  if (hour === null) return CUSTOM_SCHEDULE;
  const time = `${twoDigits(hour)}:${twoDigits(minute)}`;

  if (dayField === '*' && weekdayField === '*') return `Daily at ${time}`;

  if (dayField === '*') {
    const days = weekdays(weekdayField);
    if (days === null || days.length === 0) return CUSTOM_SCHEDULE;
    if (days.length === 7) return `Daily at ${time}`;
    if (days.join(',') === MONDAY_TO_FRIDAY) return `Weekdays at ${time}`;
    return `Weekly on ${dayList(days)}, ${time}`;
  }

  if (weekdayField === '*') {
    const day = inRange(dayField, 1, 31);
    if (day === null) return CUSTOM_SCHEDULE;
    return `Monthly on the ${ordinal(day)}, ${time}`;
  }

  return CUSTOM_SCHEDULE;
}
