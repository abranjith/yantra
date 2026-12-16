/**
 * The failure an ask/research pipeline manifest records when its run fails:
 * the failure class and the error's message, so the run's Ledger reason can
 * say what went wrong (the same message `report.md` already carries).
 */

import type { FailureClass } from '@yantra/protocol';

/** The longest recorded failure message, in characters. */
export const FAILURE_REASON_MAX = 500;

// eslint-disable-next-line no-control-regex -- matching control characters is the point.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]+/gu;

/** The snake_case manifest fields for a failed pipeline run. */
export function failureFields(failure: {
  readonly failureClass: FailureClass;
  readonly error: unknown;
}): { readonly failure_class: FailureClass; readonly failure_reason: string } {
  const raw = failure.error instanceof Error ? failure.error.message : String(failure.error);
  const message = raw.replace(CONTROL, ' ').replace(/\s+/gu, ' ').trim();
  return {
    failure_class: failure.failureClass,
    failure_reason:
      message.length > FAILURE_REASON_MAX
        ? `${message.slice(0, FAILURE_REASON_MAX - 1)}…`
        : message,
  };
}
