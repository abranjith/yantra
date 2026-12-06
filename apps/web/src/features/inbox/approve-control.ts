/**
 * Which approve control a consent gets (FEAT-073 TASK-008): the control
 * follows what approving would do, not where the request comes from.
 *
 * - `irreversible`, `hard_to_reverse` and `unknown` take a **hold**: the
 *   GuardedSwitch, with its untimed "Confirm without holding…" review.
 * - `reversible` takes a plain **button**.
 *
 * The rule is the same for a live run and a parked one.
 */

import type { ConfirmationRequest } from '@yantra/protocol';

/** The approve control for a consent request. */
export type ApproveControl = 'hold' | 'button';

/** See the module comment. */
export function approveControlFor(
  request: Pick<ConfirmationRequest, 'consequence'>,
): ApproveControl {
  return request.consequence === 'reversible' ? 'button' : 'hold';
}

/** What approving does, in words, for the card's Effect row. */
export function consequenceWords(consequence: ConfirmationRequest['consequence']): string {
  switch (consequence) {
    case 'reversible':
      return 'Can be undone';
    case 'hard_to_reverse':
      return 'Hard to undo';
    case 'irreversible':
      return 'Can’t be undone';
    default:
      return 'Not known whether it can be undone';
  }
}
