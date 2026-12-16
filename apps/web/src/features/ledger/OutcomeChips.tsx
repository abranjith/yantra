/**
 * The Ledger's outcome filter (FEAT-073 TASK-006, Interface Study 02
 * `Ledger`): one toggle chip per outcome, all on by default.
 *
 * - Each chip is labelled with the outcome's one word (`OUTCOME_LABELS`).
 * - Each chip shows a dot whose shape differs per outcome (circle, half
 *   circle, diamond, square, ring) as well as its signal color,
 *   so the state is never color alone; `aria-pressed` says whether it is on.
 * - The chips write the Ledger's existing `outcome` search param: the list
 *   of outcomes included, or nothing when all are on. The last chip that is
 *   on cannot be turned off, so the filter never hides everything.
 */

import type { LedgerOutcomeFilter } from '@yantra/protocol';
import { cn, OUTCOME_LABELS } from '@yantra/ui';
import type { ReactNode } from 'react';

/** The chips, in order: protocol ids, plain labels, dot shape and signal. */
export const OUTCOME_CHIPS: readonly {
  readonly id: LedgerOutcomeFilter;
  readonly label: string;
  /** The dot's shape, so each outcome reads without color. */
  readonly dot: string;
}[] = [
  {
    id: 'fulfilled',
    label: OUTCOME_LABELS.fulfilled,
    dot: 'size-2 rounded-full bg-signal-fulfilled',
  },
  {
    id: 'partial',
    label: OUTCOME_LABELS.partial,
    dot: 'h-2 w-1 rounded-s-full bg-signal-partial',
  },
  { id: 'handoff', label: OUTCOME_LABELS.handoff, dot: 'size-1.5 rotate-45 bg-signal-needs-you' },
  { id: 'failed', label: OUTCOME_LABELS.failed, dot: 'size-2 bg-signal-failed' },
  {
    id: 'aborted',
    label: OUTCOME_LABELS.aborted,
    dot: 'size-2 rounded-full border-2 border-ink-2',
  },
];

const ALL: readonly LedgerOutcomeFilter[] = OUTCOME_CHIPS.map((chip) => chip.id);

/** The outcomes switched on for a search param value (absent means all). */
export function includedOutcomes(param: string | undefined): ReadonlySet<LedgerOutcomeFilter> {
  if (param === undefined || param === '') return new Set(ALL);
  const words = param
    .split(',')
    .filter((word): word is LedgerOutcomeFilter => (ALL as readonly string[]).includes(word));
  return new Set(words.length === 0 ? ALL : words);
}

/** The param value for `included`: undefined when every outcome is on. */
export function outcomeParam(included: ReadonlySet<LedgerOutcomeFilter>): string | undefined {
  if (ALL.every((id) => included.has(id))) return undefined;
  return ALL.filter((id) => included.has(id)).join(',');
}

export interface OutcomeChipsProps {
  /** The `outcome` search param as it is now. */
  readonly value: string | undefined;
  readonly onChange: (next: string | undefined) => void;
}

/** See the module comment. */
export function OutcomeChips({ value, onChange }: OutcomeChipsProps): ReactNode {
  const included = includedOutcomes(value);
  return (
    <div role="group" aria-label="Outcome" className="flex flex-wrap gap-1.5">
      {OUTCOME_CHIPS.map((chip) => {
        const on = included.has(chip.id);
        const last = on && included.size === 1;
        return (
          <button
            key={chip.id}
            type="button"
            aria-pressed={on}
            aria-disabled={last || undefined}
            data-outcome={chip.id}
            onClick={() => {
              if (last) return;
              const next = new Set(included);
              if (on) next.delete(chip.id);
              else next.add(chip.id);
              onChange(outcomeParam(next));
            }}
            className={cn(
              'inline-flex h-8 items-center gap-2 rounded-full border px-3 text-caption font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
              on
                ? 'border-rule-strong bg-surface text-ink'
                : 'border-rule bg-transparent text-ink-3',
            )}
          >
            <span
              aria-hidden="true"
              data-part="dot"
              className={cn('shrink-0', chip.dot, !on && 'opacity-40')}
            />
            {chip.label}
          </button>
        );
      })}
    </div>
  );
}
