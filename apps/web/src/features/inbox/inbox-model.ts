/**
 * The Inbox's sections and words (Interface Study 02 `Inbox`, FEAT-073
 * TASK-008), kept apart from the cards so they can be tested directly.
 *
 * - **Needs you now**: consents a live run is waiting on.
 * - **Waiting for you**: parked consents, settings that changed before a
 *   queued run started, missing information, handoffs, unclear starts.
 * - **Earlier**: decided or expired consents.
 *
 * The badge counts Now plus Waiting; the host's `inbox.count` does the same.
 */

import type {
  DriftDifference,
  InboxItem,
  JsonValue,
  RunRecoveryAssessment,
} from '@yantra/protocol';
import { jsonEqual } from '@yantra/protocol/commands';

import {
  buildComposerModel,
  valuesFromArgv,
  type ComposerModel,
  type ComposerPath,
} from '../composer/composer-model.js';

/** The three sections, in page order. */
export interface InboxSections {
  readonly now: readonly InboxItem[];
  readonly waiting: readonly InboxItem[];
  readonly earlier: readonly InboxItem[];
}

/** Splits the host's items into the page's sections, keeping the host's order. */
export function inboxSections(items: readonly InboxItem[]): InboxSections {
  return {
    now: items.filter((item) => item.kind === 'consent_live'),
    waiting: items.filter((item) => item.kind !== 'consent_live' && item.kind !== 'expired'),
    earlier: items.filter((item) => item.kind === 'expired'),
  };
}

/** The badge count: Now plus Waiting. */
export function waitingCount(items: readonly InboxItem[]): number {
  const sections = inboxSections(items);
  return sections.now.length + sections.waiting.length;
}

/** The eyebrow of each kind of card, in words. */
export const KIND_WORDS: Readonly<Record<InboxItem['kind'], string>> = {
  consent_live: 'Consent · live run',
  consent_parked: 'Paused schedule',
  needs_review: 'Settings changed',
  input: 'Missing information',
  handoff: 'Run needs you',
  start_unknown: 'Unclear start',
  expired: 'Earlier',
};

const CLOCK = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const SHORT_DATE = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric' });

/** A time of day ("14:32" or "2:32 PM", by locale). */
export function clock(iso: string): string {
  return CLOCK.format(new Date(iso));
}

/** How long a request has waited: "waiting 2 min", "waiting 1 h 5 min". */
export function waitedWords(raisedAt: string, now: Date = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(raisedAt)) / 60_000));
  if (minutes < 1) return 'waiting under a minute';
  if (minutes < 60) return `waiting ${String(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0
    ? `waiting ${String(hours)} h`
    : `waiting ${String(hours)} h ${String(rest)} min`;
}

/** What happens when nobody answers a live consent. */
export function denyDefaultSentence(deadlineAt: string | null | undefined): string {
  return deadlineAt === null || deadlineAt === undefined
    ? 'Deny is the default: nothing happens until you answer, and the run waits while you are here.'
    : `Deny is the default: if nobody answers by ${clock(deadlineAt)}, the run stops as a handoff and nothing happens.`;
}

/** The outcome word of an Earlier item. */
export function earlierWord(item: InboxItem): string {
  switch (item.intervention?.state) {
    case 'granted':
      return 'Approved';
    case 'denied':
      return 'Denied';
    case 'timed_out':
      return 'Timed out';
    default:
      return 'Recorded';
  }
}

/** The date of an Earlier item ("Mon 23"). */
export function earlierDate(iso: string): string {
  return SHORT_DATE.format(new Date(iso));
}

/** One answer to a missing item. */
export interface MissingAnswer {
  readonly label: string;
  readonly value: string;
}

/**
 * The goal with the answers added as plain text, one "Label: answer" line
 * each after a blank line. Empty answers are left out.
 */
export function goalWithAnswers(goal: string, answers: readonly MissingAnswer[]): string {
  const lines = answers
    .map((answer) => ({ label: answer.label.trim(), value: answer.value.trim() }))
    .filter((answer) => answer.value.length > 0)
    .map((answer) => `${answer.label}: ${answer.value}`);
  return lines.length === 0 ? goal : `${goal.trimEnd()}\n\n${lines.join('\n')}`;
}

const REPEATABLE: ReadonlySet<string> = new Set(['ask', 'research', 'do']);

/**
 * The run again an `input` item submits: the prior command with current
 * settings, its goal followed by the answers. Null when the prior command
 * cannot be rebuilt (only ask, research and do take a goal).
 */
export function inputRunAgainModel(
  assessment: RunRecoveryAssessment,
  cwd: string,
  answers: readonly MissingAnswer[],
): ComposerModel | null {
  const again = assessment.run_again;
  const path = again.path?.[0];
  if (path === undefined || again.path?.length !== 1 || !REPEATABLE.has(path)) return null;
  if (again.argv === null) return null;
  const values = valuesFromArgv(path as ComposerPath, again.argv, cwd);
  if (values === null) return null;
  return buildComposerModel({
    path: path as ComposerPath,
    values: { ...values, positional: goalWithAnswers(values.positional, answers) },
    effective: null,
  });
}

/** A setting's value as the table shows it. */
export function settingWords(value: JsonValue | null): string {
  if (value === null) return 'not set';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

/** The differences whose values really differ, for the Settings changed table. */
export function changedSettings(
  differences: readonly DriftDifference[],
): readonly DriftDifference[] {
  return differences.filter((difference) => !jsonEqual(difference.submitted, difference.current));
}

/** The goal (or workflow name) of a queued command: its first argument that is not a flag. */
export function invocationGoal(argv: readonly string[]): string | null {
  return argv.find((value) => !value.startsWith('-')) ?? null;
}
