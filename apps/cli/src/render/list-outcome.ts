/**
 * The status segment of a `yantra list` run row.
 *
 * A finished run has one status, its outcome, worded as the app's Ledger words
 * it (`OUTCOME_LABELS`: Done, Partial, Needs you, Failed, Stopped). A run in
 * progress has no outcome yet and shows its status word (`running`).
 *
 * The app's OutcomeBadge parity test imports this exact function (FEAT-066),
 * so the terminal and the app cannot word a run differently.
 */

import { OUTCOME_LABELS, type TaskOutcome } from '@yantra/protocol';

/** The fields of a run row the status segment reads. */
export interface ListOutcomeFields {
  readonly status: string;
  readonly taskOutcome?: TaskOutcome | undefined;
}

/** The outcome's label, else (a run in progress) the status word. */
export function listOutcomeSegment(item: ListOutcomeFields): string {
  return item.taskOutcome === undefined ? item.status : OUTCOME_LABELS[item.taskOutcome];
}
