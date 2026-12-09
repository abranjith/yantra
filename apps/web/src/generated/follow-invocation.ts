/**
 * Submits one app invocation and follows it to its end, so a form can say
 * what happened instead of going quiet after "Run" (fix app-ui-defects).
 *
 * The listeners are attached before `command.invoke` is sent: the
 * invocation ID is the caller's, and a quick command can finish before the
 * invoke reply arrives. `invocation.result` carries the outcome and its
 * words; `invocation.changed` covers a missed result notice (its exit code,
 * a second later) and the states that end without a result (never started,
 * discarded) or wait on the user (needs review, start unknown).
 */

import type {
  CommandInvocation,
  CommandResultMessage,
  InvocationState,
  InvocationSummary,
} from '@yantra/protocol';

import type { AppRpc } from '../host/app-rpc.js';

/** How a followed invocation ended. */
export type InvocationOutcome =
  | { readonly kind: 'succeeded' }
  | { readonly kind: 'failed'; readonly problem: string }
  /** It waits on the user in the Inbox; nothing failed yet. */
  | { readonly kind: 'held'; readonly message: string };

/** What a failed command said, in words. */
export function failureWords(outcome: CommandResultMessage): string {
  if (outcome.type === 'error') {
    return [outcome.message, outcome.remediation].filter((part) => part !== null).join(' ');
  }
  const text = outcome.text?.trim() ?? '';
  return text === '' ? `It stopped with exit code ${String(outcome.exit_code)}.` : text;
}

/** How long a result notice may trail the `finished` change before the exit code is used. */
export const RESULT_GRACE_MS = 1_000;

/** The outcome a state ends in without a result, or null while it is still under way. */
export function outcomeOfState(state: InvocationState): InvocationOutcome | null {
  switch (state) {
    case 'never_started':
      return { kind: 'failed', problem: 'It did not start.' };
    case 'discarded':
      return { kind: 'failed', problem: 'It was discarded before it ran.' };
    case 'needs_review':
    case 'start_unknown':
      return { kind: 'held', message: 'It is waiting for you in the Inbox.' };
    default:
      return null;
  }
}

export interface FollowOptions {
  /** Each state the invocation reports on the way, e.g. `queued`. */
  readonly onState?: (state: InvocationState) => void;
}

/**
 * Sends `invocation` and resolves once it has ended or waits on the user.
 * Never rejects: a refused invoke resolves as `failed` with its message.
 */
export function invokeAndFollow(
  rpc: AppRpc,
  invocation: CommandInvocation,
  options: FollowOptions = {},
): Promise<InvocationOutcome> {
  const invocationId = invocation.invocation_id;
  return new Promise((resolve) => {
    let settled = false;
    let grace: ReturnType<typeof setTimeout> | undefined;
    const finish = (outcome: InvocationOutcome): void => {
      if (settled) return;
      settled = true;
      if (grace !== undefined) clearTimeout(grace);
      offResult();
      offChanged();
      resolve(outcome);
    };
    const onSummary = (summary: InvocationSummary): void => {
      if (summary.invocation_id !== invocationId || settled) return;
      options.onState?.(summary.state);
      if (summary.result !== null && summary.result !== undefined) {
        // The result notice carries the words; this only keeps a missed one
        // from leaving the form waiting.
        const exitCode = summary.result.exit_code;
        grace ??= setTimeout(() => {
          finish(
            exitCode === 0
              ? { kind: 'succeeded' }
              : { kind: 'failed', problem: `It stopped with exit code ${String(exitCode)}.` },
          );
        }, RESULT_GRACE_MS);
        return;
      }
      const ended = outcomeOfState(summary.state);
      if (ended !== null) finish(ended);
    };
    const offResult = rpc.on('invocation.result', (params) => {
      if (params.invocation_id !== invocationId) return;
      const outcome = params.outcome as CommandResultMessage;
      finish(
        outcome.exit_code === 0
          ? { kind: 'succeeded' }
          : { kind: 'failed', problem: failureWords(outcome) },
      );
    });
    const offChanged = rpc.on('invocation.changed', (params) => {
      onSummary(params as unknown as InvocationSummary);
    });
    rpc
      .request<InvocationSummary>('command.invoke', {
        invocation,
        displayed_effective: { settings: [], content: [] },
      })
      .then(onSummary)
      .catch((error: unknown) => {
        finish({ kind: 'failed', problem: error instanceof Error ? error.message : String(error) });
      });
  });
}
