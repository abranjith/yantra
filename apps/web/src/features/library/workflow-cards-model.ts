/**
 * The words on a Library workflow card (FEAT-073 TASK-009, Interface Study 02
 * `Library`), kept apart from the cards so they can be tested directly.
 */

import type { ListRunItem, ListWorkflowItem, ScheduleRow } from '@yantra/protocol';
import type { TwinShell } from '@yantra/ui';

import { hostShell, twinText } from '../cockpit/cli-twin.js';
import { formatWhen } from '../format.js';

import { describeCron } from './cron-words.js';

/** `-p k=v` for each param, in order. */
export function paramArgs(params: Readonly<Record<string, string>>): string[] {
  return Object.entries(params).flatMap(([key, value]) => ['-p', `${key}=${value}`]);
}

/**
 * The Run twin: `yantra run <name> -p k=v…`, with the params a run of this
 * workflow is known to take (in their order), else bare; for `shell` (the
 * computer's own by default).
 */
export function runTwinText(
  name: string,
  params: Readonly<Record<string, string>> = {},
  shell: TwinShell = hostShell(),
): string {
  return twinText(['run'], [name, ...paramArgs(params)], shell);
}

/** Whether a workflow matches the find field: its name or description, any case. */
export function matchesFind(item: ListWorkflowItem, find: string): boolean {
  const needle = find.trim().toLowerCase();
  if (needle === '') return true;
  return (
    item.name.toLowerCase().includes(needle) ||
    (item.description ?? '').toLowerCase().includes(needle)
  );
}

/** The schedule of `name`, when one is registered: the first enabled one, else the first. */
export function scheduleFor(
  schedules: readonly ScheduleRow[],
  name: string,
): ScheduleRow | undefined {
  const mine = schedules.filter((row) => row.workflowName === name);
  return mine.find((row) => row.enabled) ?? mine[0];
}

/** The Schedule line in two parts: the cron in words, then its state or next fire (or null). */
export interface ScheduleParts {
  readonly words: string;
  readonly detail: string | null;
}

/** See {@link ScheduleParts}; "Not scheduled" when there is no schedule. */
export function scheduleParts(row: ScheduleRow | undefined, now: Date = new Date()): ScheduleParts {
  if (row === undefined) return { words: 'Not scheduled', detail: null };
  const words = describeCron(row.cronExpr);
  if (row.pendingConfirmation) return { words, detail: 'waiting for you' };
  if (!row.enabled) return { words, detail: 'paused' };
  if (row.nextFireAt === null) return { words, detail: null };
  return { words, detail: `next ${formatWhen(row.nextFireAt, now)}` };
}

/** The card's Schedule line: the cron in words plus what comes next, or "Not scheduled". */
export function scheduleWords(row: ScheduleRow | undefined, now: Date = new Date()): string {
  const parts = scheduleParts(row, now);
  return parts.detail === null ? parts.words : `${parts.words} · ${parts.detail}`;
}

/** The outcome shown on a card. */
export type LastRunOutcome = 'fulfilled' | 'partial' | 'handoff' | 'failed' | 'aborted' | 'other';

/** The card's Last run: the outcome and its word, plus when. */
export interface LastRunWords {
  readonly outcome: LastRunOutcome | 'never';
  readonly word: string;
  readonly when: string;
}

const OUTCOME_WORDS: Readonly<Record<LastRunOutcome, string>> = {
  fulfilled: 'Fulfilled',
  partial: 'Partial',
  handoff: 'Handoff',
  failed: 'Failed',
  aborted: 'Aborted',
  other: 'Not recorded',
};

/** The Last run line for `run`, or "Never run" with the day the workflow was saved. */
export function lastRunWords(
  run: ListRunItem | undefined,
  workflow: ListWorkflowItem,
  now: Date = new Date(),
): LastRunWords {
  if (run === undefined) {
    return {
      outcome: 'never',
      word: 'Never run',
      when: `Saved ${formatWhen(workflow.modifiedAt, now)}`,
    };
  }
  // A run without a recorded outcome whose status is an outcome word (a
  // handoff stop, say) takes that outcome's shape and color.
  const outcome: LastRunOutcome =
    run.taskOutcome ??
    (Object.hasOwn(OUTCOME_WORDS, run.status) && run.status !== 'other'
      ? (run.status as LastRunOutcome)
      : 'other');
  return {
    outcome,
    word: outcome === 'other' ? capitalized(run.status) : OUTCOME_WORDS[outcome],
    when: formatWhen(run.startedAt, now),
  };
}

function capitalized(word: string): string {
  return `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
}
