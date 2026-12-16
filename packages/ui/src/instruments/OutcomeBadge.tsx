import type { LedgerDisplayedState, TaskOutcome } from '@yantra/protocol';
import type { ReactNode } from 'react';

import { Icon } from '../icons/Icon.js';
import type { IconName } from '../icons/registry.js';
import { cn, tv } from '../lib/cn.js';

/**
 * OutcomeBadge (FEAT-066): how a run ended, in the one vocabulary the CLI and
 * the app share.
 *
 * - A finished run shows its outcome as one of five words
 *   ({@link OUTCOME_LABELS}: Done, Partial, Needs you, Failed, Stopped),
 *   the same word `yantra list` prints.
 * - An unfinished run shows its displayed state (plan §8) instead.
 * - A run with neither shows its status word, capitalized.
 *
 * Why a run did not simply finish is a separate line (`outcomeReason`) shown
 * beside the badge by the screen that has room for it.
 *
 * Color is never the only signal: every tone pairs with an icon and text.
 */

/**
 * The word each outcome is shown as. Drshya imports protocol types only, so
 * this restates protocol's `OUTCOME_LABELS`; a parity test keeps the two equal.
 */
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

/** How each displayed state reads (plan §8). */
export const DISPLAYED_STATE_LABELS: Readonly<Record<LedgerDisplayedState, string>> = {
  queued: 'queued',
  starting: 'starting',
  running: 'running',
  waiting_for_you: 'waiting for you',
  needs_review: 'needs review',
  start_outcome_unknown: 'start outcome unknown',
  worker_not_responding: 'worker not responding',
  unknown_owner: 'status unknown',
};

type Tone = 'fulfilled' | 'caution' | 'failed' | 'neutral' | 'attention';

/**
 * Each outcome's signal. A handoff is the person's turn, so it takes the
 * needs-you signal (Rani), not the partial one (Interface Study 02).
 */
export const OUTCOME_TONE: Readonly<Record<TaskOutcome, Tone>> = {
  fulfilled: 'fulfilled',
  partial: 'caution',
  handoff: 'attention',
  failed: 'failed',
  aborted: 'neutral',
};

const OUTCOME_ICON: Readonly<Record<TaskOutcome, IconName>> = {
  fulfilled: 'outcome.fulfilled',
  partial: 'outcome.partial',
  handoff: 'glyph.handoff',
  failed: 'outcome.failed',
  aborted: 'outcome.aborted',
};

const STATE_TONE: Readonly<Record<LedgerDisplayedState, Tone>> = {
  queued: 'neutral',
  starting: 'neutral',
  running: 'neutral',
  waiting_for_you: 'attention',
  needs_review: 'attention',
  start_outcome_unknown: 'caution',
  worker_not_responding: 'caution',
  unknown_owner: 'caution',
};

const STATE_ICON: Readonly<Record<LedgerDisplayedState, IconName>> = {
  queued: 'status.info',
  starting: 'glyph.bindu',
  running: 'glyph.bindu',
  waiting_for_you: 'status.needsYou',
  needs_review: 'status.needsYou',
  start_outcome_unknown: 'status.info',
  worker_not_responding: 'status.info',
  unknown_owner: 'status.info',
};

export const outcomeBadgeStyles = tv({
  base: 'inline-flex items-center gap-1 rounded-chip border px-2 py-0.5 text-caption font-semibold whitespace-nowrap',
  variants: {
    tone: {
      fulfilled: 'border-signal-fulfilled bg-surface text-signal-fulfilled-ink',
      caution: 'border-signal-partial bg-surface text-signal-partial-ink',
      failed: 'border-signal-failed bg-surface text-signal-failed-ink',
      attention: 'border-signal-needs-you bg-surface text-signal-needs-you-ink',
      neutral: 'border-rule bg-sunken text-ink-2',
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export interface OutcomeBadgeProps {
  /** The run's status word, shown only when it recorded no outcome. */
  readonly status?: string | undefined;
  readonly taskOutcome?: TaskOutcome | undefined;
  /** Set for a run that has not ended; it replaces the outcome text. */
  readonly displayedState?: LedgerDisplayedState | undefined;
  readonly className?: string;
}

function capitalized(word: string): string {
  return `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
}

/**
 * The badge text: the displayed state of an unfinished run, else the outcome
 * word, else the status word, capitalized.
 */
export function outcomeLabel({
  status,
  taskOutcome,
  displayedState,
}: Pick<OutcomeBadgeProps, 'status' | 'taskOutcome' | 'displayedState'>): string {
  if (displayedState !== undefined) return capitalized(DISPLAYED_STATE_LABELS[displayedState]);
  if (taskOutcome !== undefined) return OUTCOME_LABELS[taskOutcome];
  return capitalized(status ?? 'unknown');
}

/** See the module comment. */
export function OutcomeBadge({
  status,
  taskOutcome,
  displayedState,
  className,
}: OutcomeBadgeProps): ReactNode {
  const tone: Tone =
    displayedState !== undefined
      ? STATE_TONE[displayedState]
      : taskOutcome !== undefined
        ? OUTCOME_TONE[taskOutcome]
        : 'neutral';
  const icon: IconName =
    displayedState !== undefined
      ? STATE_ICON[displayedState]
      : taskOutcome !== undefined
        ? OUTCOME_ICON[taskOutcome]
        : 'status.info';
  return (
    <span
      data-part="outcome"
      data-tone={tone}
      {...(taskOutcome === undefined ? {} : { 'data-outcome': taskOutcome })}
      className={cn(outcomeBadgeStyles({ tone }), className)}
    >
      <Icon name={icon} size={16} />
      <span data-part="text">{outcomeLabel({ status, taskOutcome, displayedState })}</span>
    </span>
  );
}
