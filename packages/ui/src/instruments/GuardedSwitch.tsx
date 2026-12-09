import { useEffect, useRef, useState, type ReactNode } from 'react';

import { cn } from '../lib/cn.js';
import { buttonStyles } from '../primitives/Button.js';

/**
 * GuardedSwitch (FEAT-068; laid out as Interface Study 02 `Inbox` draws it,
 * FEAT-073 TASK-008): the consent control for an action that is hard or
 * impossible to undo.
 *
 * - **Deny** comes first and decides at once.
 * - **Hold to confirm** approves only after a press held for
 *   {@link guardedSwitchHoldMs}; its fill grows while held, and letting go
 *   early does nothing.
 * - **Confirm without holding…** (or Enter or Space on the hold button) opens
 *   an untimed review with Deny focused first, then Approve and Cancel, for
 *   anyone who cannot or would rather not hold.
 * - The time left is announced politely and marked `data-volatile`.
 */
export interface GuardedSwitchProps {
  /** The action, for the control's accessible name ("Confirmation: …"). */
  readonly actionLabel: string;
  /** The sentence under the buttons: what holding does and what Deny-by-default means. */
  readonly consequence?: string;
  readonly deadlineAt: string | null;
  readonly onDecide: (decision: 'granted' | 'denied') => void | Promise<unknown>;
  readonly disabled?: boolean;
  readonly pendingResponse?: boolean;
}

const HOLD_MS = 1_200;

/** Consent control: pointer approval requires a hold; keyboard approval requires review. */
export function GuardedSwitch({
  actionLabel,
  consequence = 'This action may have lasting effects.',
  deadlineAt,
  onDecide,
  disabled = false,
  pendingResponse = false,
}: GuardedSwitchProps): ReactNode {
  const [review, setReview] = useState(false);
  const [holding, setHolding] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(() => remainingSeconds(deadlineAt));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const denyRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!review) return;
    denyRef.current?.focus();
  }, [review]);

  useEffect(() => {
    if (deadlineAt === null) return;
    const update = (): void => setRemaining(remainingSeconds(deadlineAt));
    update();
    const interval = setInterval(update, 1_000);
    return () => clearInterval(interval);
  }, [deadlineAt]);

  useEffect(() => () => clearHold(), []);

  const blocked = disabled || pendingResponse || submitting;
  const expired = remaining === 0;

  const decide = (decision: 'granted' | 'denied'): void => {
    if (blocked) return;
    setSubmitting(true);
    void Promise.resolve(onDecide(decision)).finally(() => setSubmitting(false));
    setReview(false);
    openerRef.current?.focus();
  };

  const startHold = (): void => {
    if (blocked || expired) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      decide('granted');
    }, HOLD_MS);
  };

  function clearHold(): void {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  }

  return (
    <div role="group" className="flex flex-col gap-2.5" aria-label={`Confirmation: ${actionLabel}`}>
      {!review ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={blocked}
              className={buttonStyles({ variant: 'secondary' })}
              onClick={() => decide('denied')}
            >
              Deny
            </button>
            <button
              ref={openerRef}
              type="button"
              data-part="hold"
              data-holding={holding ? '' : undefined}
              disabled={blocked || expired}
              className={cn(
                'relative inline-flex h-10 items-center overflow-hidden rounded-control border border-accent px-4 text-caption font-semibold text-accent-ink',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50',
              )}
              onPointerDown={(event) => {
                if (event.pointerType === 'mouse' || event.pointerType === 'touch') startHold();
              }}
              onPointerUp={clearHold}
              onPointerLeave={clearHold}
              onPointerCancel={clearHold}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setReview(true);
                }
              }}
              onClick={(event) => {
                if (event.detail > 0) event.preventDefault();
              }}
            >
              <span
                aria-hidden="true"
                data-part="hold-fill"
                className={cn(
                  'absolute inset-y-0 left-0 bg-accent motion-safe:transition-[width] motion-safe:ease-linear',
                  holding ? 'w-full' : 'w-0 motion-safe:duration-150',
                )}
                style={holding ? { transitionDuration: `${String(HOLD_MS)}ms` } : undefined}
              />
              <span className={cn('relative', holding ? 'text-on-accent' : null)}>
                Hold to confirm
              </span>
            </button>
          </div>
          <p className="text-caption text-ink-2">{consequence}</p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={blocked || expired}
              className="cursor-pointer text-caption text-accent-ink underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-50"
              onClick={() => setReview(true)}
            >
              Confirm without holding…
            </button>
            <p className="text-caption text-ink-3" aria-live="polite" data-volatile="">
              {remaining === null
                ? 'No time limit while you are here'
                : expired
                  ? 'Expired'
                  : `${remaining} seconds remaining`}
            </p>
          </div>
        </>
      ) : (
        <div
          className="flex flex-wrap items-center gap-2 rounded-frame border border-rule p-3"
          role="group"
          aria-label="Review approval"
        >
          <button
            ref={denyRef}
            type="button"
            className={buttonStyles({ variant: 'secondary', size: 'sm' })}
            onClick={() => decide('denied')}
          >
            Deny
          </button>
          <button
            type="button"
            className={buttonStyles({ variant: 'primary', size: 'sm' })}
            onClick={() => decide('granted')}
          >
            Approve
          </button>
          <button
            type="button"
            className={buttonStyles({ variant: 'quiet', size: 'sm' })}
            onClick={() => {
              setReview(false);
              openerRef.current?.focus();
            }}
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

function remainingSeconds(deadlineAt: string | null): number | null {
  if (deadlineAt === null) return null;
  const delta = Date.parse(deadlineAt) - Date.now();
  return Math.max(0, Math.ceil(delta / 1_000));
}

export function guardedSwitchHoldMs(): number {
  return HOLD_MS;
}
