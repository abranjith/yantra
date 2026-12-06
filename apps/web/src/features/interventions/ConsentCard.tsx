/**
 * A consent in the Inbox (FEAT-068; laid out as Interface Study 02 `Inbox`
 * draws it, FEAT-073 TASK-008).
 *
 * - **Live** (`consent_live`, Needs you now): a Rani-framed card with the
 *   question, an Action / Site / Effect / Amount list, the run, "waiting N ·
 *   answer by HH:MM" and the sentence saying what happens when nobody answers.
 * - **Parked** (`consent_parked`, Waiting for you): the question, the step and
 *   its effect, and that approving resumes the run for this exact step only.
 * - The approve control follows {@link approveControlFor}: a hold for anything
 *   hard or impossible to undo (or unknown), a button for a reversible step.
 *   Deny always decides at once.
 */

import { Link as RouterLink } from '@tanstack/react-router';
import type { ConfirmationRequest, DecisionResponse, InboxItem } from '@yantra/protocol';
import { Button, GuardedSwitch } from '@yantra/ui';
import { useEffect, useState, type ReactNode } from 'react';

import { approveControlFor, consequenceWords } from '../inbox/approve-control.js';
import { clock, denyDefaultSentence, waitedWords } from '../inbox/inbox-model.js';
import { InboxCardFrame } from '../inbox/InboxCardFrame.js';

import { decisionMessage } from './decision-messages.js';
import type { InterventionsStore } from './interventions-store.js';

/** The sentence under a parked consent. */
export const PARKED_SENTENCE =
  'Approving resumes the run without a model, for this exact step only. If the step has changed, it stops again.';

function amount(request: ConfirmationRequest): string | null {
  const cost = request.expected_cost;
  if (cost === null) return null;
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: cost.currency }).format(
      cost.amount,
    );
  } catch {
    // A descriptive currency ("credits") is not an ISO code.
    return `${String(cost.amount)} ${cost.currency}`;
  }
}

/** Re-renders every half minute, for "waiting N min". */
function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(interval);
  }, []);
  return now;
}

function Facts({ request }: { readonly request: ConfirmationRequest }): ReactNode {
  const cost = amount(request);
  const rows: [string, string][] = [
    ['Action', `${request.action_kind} · ${request.description}`],
    ['Site', request.host],
    ['Effect', consequenceWords(request.consequence)],
  ];
  if (cost !== null) rows.push(['Amount', cost]);
  return (
    <dl
      data-part="consent-facts"
      className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-control bg-sunken px-3.5 py-3 text-caption"
    >
      {rows.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-ink-2">{term}</dt>
          <dd className="text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ApproveButton({
  live,
  disabled,
  onDecide,
}: {
  readonly live: boolean;
  readonly disabled: boolean;
  readonly onDecide: (decision: 'granted' | 'denied') => void;
}): ReactNode {
  return (
    <div className="flex flex-wrap items-center gap-2" data-part="approve-button">
      <Button variant="secondary" isDisabled={disabled} onPress={() => onDecide('denied')}>
        Deny
      </Button>
      <Button variant="primary" isDisabled={disabled} onPress={() => onDecide('granted')}>
        {live ? 'Approve' : 'Approve and resume'}
      </Button>
    </div>
  );
}

export function ConsentCard({
  item,
  store,
}: {
  readonly item: InboxItem;
  readonly store: InterventionsStore;
}): ReactNode {
  const [response, setResponse] = useState<DecisionResponse | null>(null);
  const [pending, setPending] = useState(false);
  const now = useMinuteClock();
  const request = item.intervention?.request;
  const live = item.kind === 'consent_live';
  if (request === null || request === undefined) {
    return (
      <InboxCardFrame item={item} heading="Unreadable consent request">
        <p className="text-caption text-ink-2">
          This request could not be read. Answer it in a terminal with{' '}
          <code className="type-engine">yantra confirm {item.run_id ?? ''}</code>.
        </p>
      </InboxCardFrame>
    );
  }

  const decide = async (decision: 'granted' | 'denied'): Promise<void> => {
    setPending(true);
    try {
      setResponse(await store.answer(item, decision));
    } finally {
      setPending(false);
    }
  };
  const deadline = item.intervention?.attended_deadline_at ?? null;
  const control = approveControlFor(request);
  const holdSentence = `Press and hold to confirm. ${live ? denyDefaultSentence(deadline) : PARKED_SENTENCE}`;

  return (
    <InboxCardFrame
      item={item}
      live={live}
      heading={request.description}
      meta={
        live
          ? `${waitedWords(item.raised_at, now)}${deadline === null ? '' : ` · answer by ${clock(deadline)}`}`
          : clock(item.raised_at)
      }
      run={
        item.run_id === null ? null : (
          <RouterLink
            to={live ? '/mission/runs/$runId' : '/runs/$runId'}
            params={{ runId: item.run_id }}
            className="type-engine text-caption text-accent-ink underline underline-offset-2"
          >
            {item.run_id}
          </RouterLink>
        )
      }
    >
      {live ? (
        <Facts request={request} />
      ) : (
        <>
          <p className="text-caption text-ink-2" data-part="step">
            Step {request.step_id} · {request.action_kind} on {request.host} ·{' '}
            {consequenceWords(request.consequence)}
          </p>
          {control === 'button' ? (
            <p className="text-caption text-ink-2">{PARKED_SENTENCE}</p>
          ) : null}
        </>
      )}
      {response !== null ? (
        <p role="status" className="text-caption text-ink-2">
          {decisionMessage(response)}
        </p>
      ) : control === 'hold' ? (
        <GuardedSwitch
          actionLabel={`${request.action_kind} on ${request.host}`}
          consequence={holdSentence}
          deadlineAt={deadline}
          onDecide={decide}
          pendingResponse={pending}
        />
      ) : (
        <>
          <ApproveButton
            live={live}
            disabled={pending}
            onDecide={(decision) => void decide(decision)}
          />
          {live ? <p className="text-caption text-ink-2">{denyDefaultSentence(deadline)}</p> : null}
        </>
      )}
    </InboxCardFrame>
  );
}
