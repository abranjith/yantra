/**
 * How a finished run is worded everywhere it is shown: the app's Ledger, its
 * run page and `yantra list` (one vocabulary, so the CLI and the app cannot
 * drift).
 *
 * A run has exactly one status, its {@link TaskOutcome}, shown as one of five
 * words, and a one-line reason whenever it did not simply finish. The reason is
 * built once, when the run is recorded in the history index, from the facts the
 * run left behind ({@link describeOutcome}).
 */

import type { BriefNotice } from './brief.js';
import type { FailureClass } from './security.js';
import type { TaskOutcome, TerminationReason } from './task-outcome.js';

/** The word each outcome is shown as. */
export const OUTCOME_LABELS: Readonly<Record<TaskOutcome, string>> = {
  fulfilled: 'Done',
  partial: 'Partial',
  handoff: 'Needs you',
  failed: 'Failed',
  aborted: 'Stopped',
};

/** Outcomes in the order they are listed (filters, legends). */
export const OUTCOME_ORDER: readonly TaskOutcome[] = [
  'fulfilled',
  'partial',
  'handoff',
  'failed',
  'aborted',
];

/** A label as typed on the command line: lowercase, spaces as hyphens (`needs-you`). */
export function outcomeFlagWord(outcome: TaskOutcome): string {
  return OUTCOME_LABELS[outcome].toLowerCase().replace(/\s+/gu, '-');
}

/**
 * The outcome a typed word names: a label in any case (`Done`, `needs-you`,
 * `needs you`) or the protocol word (`fulfilled`). Null for anything else.
 */
export function outcomeFromWord(word: string): TaskOutcome | null {
  const typed = word
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/gu, '-');
  for (const outcome of OUTCOME_ORDER) {
    if (typed === outcome || typed === outcomeFlagWord(outcome)) return outcome;
  }
  return null;
}

/**
 * The Brief notices that mean the answer fell short of what was asked: too
 * little evidence, part of the declared contract not delivered, or a run
 * budget that ran out. Only these make a saved `ask`/`research` Brief
 * `partial`; a source that failed to load or was dropped as off-topic is
 * disclosed on the Brief and leaves the run `fulfilled`.
 */
export const SHORTFALL_NOTICE_KINDS: ReadonlySet<BriefNotice['kind']> = new Set<
  BriefNotice['kind']
>(['limited_evidence', 'contract_gap', 'budget_exhausted']);

/** True when a notice means the answer fell short (see {@link SHORTFALL_NOTICE_KINDS}). */
export function isShortfallNotice(notice: Pick<BriefNotice, 'kind'>): boolean {
  return SHORTFALL_NOTICE_KINDS.has(notice.kind);
}

/** The facts a run left behind that explain its outcome. */
export interface OutcomeFacts {
  readonly outcome: TaskOutcome;
  /** The run's process died and a reconciler ended it (FEAT-064). */
  readonly interrupted?: boolean;
  readonly terminationReason?: string | null;
  readonly failureClass?: string | null;
  /** A human-readable error, when the run recorded one. */
  readonly message?: string | null;
  /** What a handoff is waiting on. */
  readonly blocker?: string | null;
  /** The reasons of the Brief's shortfall notices, in order. */
  readonly shortfalls?: readonly string[];
}

/** The longest reason, in characters. */
export const OUTCOME_REASON_MAX = 240;

const TERMINATION_PHRASES: Readonly<Partial<Record<TerminationReason, string>>> = {
  'wall-clock-soft': 'Ran out of time and saved what it had.',
  'wall-clock-hard': 'Hit its time limit.',
  'provider-tokens': 'Hit the model’s token limit.',
  'tool-budget': 'Used up its tool budget.',
  'repeated-tool-failure': 'Stopped after the same tool kept failing.',
  user_abort: 'You stopped the run.',
  provider_failed: 'The model provider failed.',
  stalled: 'Stopped making progress.',
  'turn-timeout': 'The model took too long to respond.',
};

const FAILURE_PHRASES: Readonly<Record<FailureClass, string>> = {
  locator_not_found: 'Could not find an element it needed on the page.',
  navigation_timeout: 'A page took too long to load.',
  rate_limited: 'A service rate-limited the run.',
  captcha_detected: 'A site asked for a human-verification check.',
  mfa_required: 'A site asked for a second sign-in factor.',
  network_error: 'A network error stopped the run.',
  scope_violation: 'It tried to leave the scope it was allowed.',
  validation_error: 'Its input or result did not pass validation.',
  ethics_refused: 'A site’s rules did not allow automated access.',
  budget_exhausted: 'Ran out of budget before saving a result.',
  user_aborted: 'You stopped the run.',
  unexpected: 'An unexpected error stopped the run.',
  resume_drift: 'The saved run no longer matched what it resumed.',
  locator_miss_in_unrecorded_frame: 'Could not find an element inside a page frame.',
  requirements_unmet: 'The result did not meet the task’s requirements.',
};

/**
 * One line, ended with a full stop, at most {@link OUTCOME_REASON_MAX}
 * characters. Prose (a notice reason, a blocker) starts with a capital; a
 * recorded error keeps its own case, so `getaddrinfo ENOTFOUND` is not rewritten.
 */
function sentence(text: string, prose = true): string {
  const clean = text.replace(/\s+/gu, ' ').trim();
  if (clean.length === 0) return clean;
  const cased = prose ? `${clean.charAt(0).toUpperCase()}${clean.slice(1)}` : clean;
  const ended = /[.!?…]$/u.test(cased) ? cased : `${cased}.`;
  return ended.length > OUTCOME_REASON_MAX ? `${ended.slice(0, OUTCOME_REASON_MAX - 1)}…` : ended;
}

function present(value: string | null | undefined): string | null {
  return value === null || value === undefined || value.trim().length === 0 ? null : value;
}

function terminationPhrase(reason: string | null | undefined): string | null {
  return reason === null || reason === undefined
    ? null
    : (TERMINATION_PHRASES[reason as TerminationReason] ?? null);
}

function failurePhrase(failureClass: string | null | undefined): string | null {
  return failureClass === null || failureClass === undefined
    ? null
    : (FAILURE_PHRASES[failureClass as FailureClass] ?? null);
}

/**
 * Why a run ended the way it did, in one sentence, or null for a run that is
 * simply done. The most specific recorded fact wins: an interruption, then a
 * handoff's blocker, a shortfall notice, the error message, the failure class
 * and the termination reason, then a plain default for the outcome.
 */
export function describeOutcome(facts: OutcomeFacts): string | null {
  const interrupted = facts.interrupted === true || facts.terminationReason === 'owner_lost';
  switch (facts.outcome) {
    case 'fulfilled':
      return null;
    case 'aborted':
      return 'You stopped the run.';
    case 'handoff': {
      const blocker = present(facts.blocker) ?? present(facts.message);
      return sentence(blocker ?? 'It needs your input to continue');
    }
    case 'partial': {
      if (interrupted) return 'Interrupted after saving part of the result.';
      const shortfalls = (facts.shortfalls ?? []).filter((reason) => present(reason) !== null);
      const [first] = shortfalls;
      if (first !== undefined) {
        const more = shortfalls.length - 1;
        return sentence(
          more > 0 ? `${first.replace(/[.\s]+$/u, '')} (+${String(more)} more)` : first,
        );
      }
      return (
        terminationPhrase(facts.terminationReason) ??
        'The result is missing part of what was asked.'
      );
    }
    case 'failed': {
      if (interrupted) return 'Interrupted: Yantra stopped before the run finished.';
      const message = present(facts.message);
      if (message !== null) return sentence(message, false);
      // `unexpected` is the catch-all: any more specific fact says more.
      const specific =
        facts.failureClass === 'unexpected' ? null : failurePhrase(facts.failureClass);
      return (
        specific ??
        terminationPhrase(facts.terminationReason) ??
        failurePhrase(facts.failureClass) ??
        'Nothing usable was saved.'
      );
    }
  }
}
