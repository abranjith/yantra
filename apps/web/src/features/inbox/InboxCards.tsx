/**
 * The Inbox cards other than consents (Interface Study 02 `Inbox`, FEAT-073
 * TASK-008).
 *
 * - **Settings changed** (`needs_review`): a Setting / When you submitted /
 *   Now table of the settings that really changed, then Start with current
 *   settings (primary), Start with the settings I submitted, and Discard.
 * - **Missing information** (`input`): one labelled field per missing item
 *   and **Run again with these**, which adds the answers to the goal as plain
 *   text.
 * - **Handoff**: the blocker as the heading, "Safest next step: …", Open
 *   result, and Resume when the run can resume.
 * - **Unclear start** (`start_unknown`): the possible-duplicate warning, with
 *   an explicit Start anyway, or Discard.
 * - **Earlier**: a compact list of decided and expired consents.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link as RouterLink } from '@tanstack/react-router';
import type { InboxItem, InvocationSummary } from '@yantra/protocol';
import { Button, TextField, buttonStyles } from '@yantra/ui';
import { useState, type ReactNode } from 'react';

import { useRpc } from '../../host/app-rpc.js';
import { RpcCallError } from '../../host/rpc-client.js';
import { useMissionContext } from '../composer/Composer.js';
import type { InterventionsStore } from '../interventions/interventions-store.js';
import { ResumeAction, useRunRecovery, useSubmit } from '../recovery/RecoveryActions.js';

import {
  changedSettings,
  clock,
  earlierDate,
  earlierWord,
  inputRunAgainModel,
  invocationGoal,
  settingWords,
  type MissingAnswer,
} from './inbox-model.js';
import { InboxCardFrame } from './InboxCardFrame.js';

/** The sentence under the missing-information fields. */
export const INPUT_SENTENCE =
  'Your answers are added to the goal as plain text. Never put a password here.';

/** The warning on an unclear start. */
export const START_UNKNOWN_SENTENCE =
  'Yantra can’t tell whether this started before the app stopped. If it did, starting it again may repeat what it did.';

function errorText(caught: unknown): string {
  if (caught instanceof RpcCallError) {
    return [caught.message, caught.remediation].filter(Boolean).join(' ');
  }
  return caught instanceof Error ? caught.message : 'Yantra could not do that.';
}

/** The queue's view of one invocation (the review differences live there). */
function useQueued(invocationId: string | null) {
  const rpc = useRpc();
  return useQuery({
    queryKey: ['queue-list'],
    enabled: invocationId !== null,
    queryFn: () => rpc.request<{ items: InvocationSummary[] }>('queue.list'),
    select: (result) => result.items.find((item) => item.invocation_id === invocationId) ?? null,
  });
}

/** Runs one queue action, then refreshes the Inbox; returns its error text, or null. */
function useQueueAction(store: InterventionsStore) {
  const rpc = useRpc();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const run = async (method: string, params: Record<string, unknown>): Promise<void> => {
    setPending(true);
    setError(null);
    try {
      await rpc.request(method, params);
      await queryClient.invalidateQueries({ queryKey: ['queue-list'] });
      await store.refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setPending(false);
    }
  };
  return { run, error, pending };
}

function QueuedCommand({ summary }: { readonly summary: InvocationSummary | null }): ReactNode {
  if (summary?.invocation === undefined) return null;
  const goal = invocationGoal(summary.invocation.argv);
  return (
    <span className="flex min-w-0 items-baseline gap-2">
      <span className="type-label text-ink-2">{summary.invocation.path.join(' ')}</span>
      {goal === null ? null : <span className="truncate text-caption text-ink">{goal}</span>}
    </span>
  );
}

function ErrorLine({ error }: { readonly error: string | null }): ReactNode {
  return error === null ? null : (
    <p role="alert" className="text-caption text-signal-failed-ink">
      {error}
    </p>
  );
}

/** Settings changed while a queued run waited. */
export function NeedsReviewCard({
  item,
  store,
}: {
  readonly item: InboxItem;
  readonly store: InterventionsStore;
}): ReactNode {
  const queued = useQueued(item.invocation_id);
  const action = useQueueAction(store);
  const summary = queued.data ?? null;
  const differences = changedSettings(summary?.review?.differences ?? []);
  const pinnable = differences.every((difference) => difference.pinnable);
  const resolve = (choice: 'current' | 'submitted' | 'discard'): void => {
    void action.run('queue.resolve_review', { invocation_id: item.invocation_id, choice });
  };
  return (
    <InboxCardFrame
      item={item}
      heading="Your settings changed while this run waited for a free slot."
      meta={summary === null ? clock(item.raised_at) : `queued ${clock(summary.queued_at)}`}
      run={<QueuedCommand summary={summary} />}
    >
      {differences.length === 0 ? null : (
        <table data-part="settings-diff" className="w-full text-caption">
          <thead>
            <tr className="text-start type-label text-ink-2">
              <th scope="col" className="py-1.5 pe-4 text-start font-[inherit]">
                Setting
              </th>
              <th scope="col" className="py-1.5 pe-4 text-start font-[inherit]">
                When you submitted
              </th>
              <th scope="col" className="py-1.5 text-start font-[inherit]">
                Now
              </th>
            </tr>
          </thead>
          <tbody>
            {differences.map((difference) => (
              <tr key={difference.key} className="border-t border-rule">
                <th scope="row" className="py-1.5 pe-4 text-start font-normal text-ink">
                  {difference.key.startsWith('content:')
                    ? difference.key.slice('content:'.length)
                    : difference.key}
                </th>
                <td className="py-1.5 pe-4 text-ink-2">{settingWords(difference.submitted)}</td>
                <td className="py-1.5 text-ink">{settingWords(difference.current)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" isDisabled={action.pending} onPress={() => resolve('current')}>
          Start with current settings
        </Button>
        <Button
          variant="secondary"
          isDisabled={action.pending || !pinnable}
          onPress={() => resolve('submitted')}
        >
          Start with the settings I submitted
        </Button>
        <Button variant="quiet" isDisabled={action.pending} onPress={() => resolve('discard')}>
          Discard
        </Button>
      </div>
      {pinnable ? null : (
        <p className="text-caption text-ink-2">
          A file this run uses changed, so the submitted version can’t be restored.
        </p>
      )}
      <ErrorLine error={action.error} />
    </InboxCardFrame>
  );
}

/** Missing information: answer it and run again. */
export function InputCard({ item }: { readonly item: InboxItem }): ReactNode {
  const missing = item.intervention?.missing ?? [];
  const [values, setValues] = useState<readonly string[]>(() => missing.map(() => ''));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const recovery = useRunRecovery(item.run_id ?? '', item.run_id !== null);
  const context = useMissionContext();
  const submit = useSubmit();
  const cwd = recovery.data?.run_again.cwd ?? context.data?.home ?? null;
  const answers: MissingAnswer[] = missing.map((entry, index) => ({
    label: entry.label,
    value: values[index] ?? '',
  }));
  const model =
    recovery.data === undefined || cwd === null
      ? null
      : inputRunAgainModel(recovery.data, cwd, answers);
  const answered = answers.some((answer) => answer.value.trim().length > 0);
  return (
    <InboxCardFrame
      item={item}
      heading={
        missing.length === 1
          ? 'The run needs one more thing from you.'
          : `The run needs ${String(missing.length)} more things from you.`
      }
      meta={clock(item.raised_at)}
      run={<RunLink runId={item.run_id} />}
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (model === null || cwd === null || !answered) return;
          setPending(true);
          void submit(model, null, cwd).then((failure) => {
            setPending(false);
            setError(failure);
          });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {missing.map((entry, index) => (
            <TextField
              key={entry.label}
              label={entry.label}
              {...(entry.reason === null ? {} : { description: entry.reason })}
              value={values[index] ?? ''}
              onChange={(next) => {
                setValues((current) => current.map((value, at) => (at === index ? next : value)));
              }}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            variant="primary"
            isDisabled={model === null || !answered || pending}
          >
            Run again with these
          </Button>
          <p className="text-caption text-ink-2">{INPUT_SENTENCE}</p>
        </div>
        {model === null && recovery.isSuccess ? (
          <p className="text-caption text-ink-2">
            This run can’t be started again from here; answer in the Mission composer instead.
          </p>
        ) : null}
        <ErrorLine error={error} />
      </form>
    </InboxCardFrame>
  );
}

function RunLink({ runId }: { readonly runId: string | null }): ReactNode {
  if (runId === null) return null;
  return (
    <RouterLink
      to="/runs/$runId"
      params={{ runId }}
      className="type-engine text-caption text-accent-ink underline underline-offset-2"
    >
      {runId}
    </RouterLink>
  );
}

function HandoffResume({ runId }: { readonly runId: string }): ReactNode {
  const recovery = useRunRecovery(runId);
  const context = useMissionContext();
  const cwd = recovery.data?.run_again.cwd ?? context.data?.home ?? null;
  if (recovery.data?.resume.available !== true || cwd === null) return null;
  return <ResumeAction assessment={recovery.data} cwd={cwd} />;
}

/** A run stopped for something only you can do. */
export function HandoffCard({
  item,
  store,
}: {
  readonly item: InboxItem;
  readonly store: InterventionsStore;
}): ReactNode {
  const handoff = item.intervention?.handoff ?? null;
  return (
    <InboxCardFrame
      item={item}
      heading={handoff?.blocker ?? item.title}
      meta={clock(item.raised_at)}
      run={<RunLink runId={item.run_id} />}
    >
      {handoff === null ? null : (
        <p className="text-caption text-ink-2">Safest next step: {handoff.safest_next_action}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {item.run_id === null ? null : (
          <RouterLink
            to="/runs/$runId"
            params={{ runId: item.run_id }}
            className={buttonStyles({ variant: 'secondary' })}
          >
            Open result
          </RouterLink>
        )}
        {item.run_id !== null && item.recovery === 'resume' ? (
          <HandoffResume runId={item.run_id} />
        ) : null}
        {item.dismissible ? (
          <Button variant="quiet" onPress={() => void store.dismiss(item.item_id)}>
            Dismiss
          </Button>
        ) : null}
      </div>
    </InboxCardFrame>
  );
}

/** A queued run whose start is unknown: it may already have run. */
export function StartUnknownCard({
  item,
  store,
}: {
  readonly item: InboxItem;
  readonly store: InterventionsStore;
}): ReactNode {
  const queued = useQueued(item.invocation_id);
  const action = useQueueAction(store);
  return (
    <InboxCardFrame
      item={item}
      heading="This may already have started."
      meta={clock(item.raised_at)}
      run={<QueuedCommand summary={queued.data ?? null} />}
    >
      <p role="note" className="text-caption text-signal-partial-ink">
        {START_UNKNOWN_SENTENCE}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          isDisabled={action.pending}
          onPress={() =>
            void action.run('queue.start', {
              invocation_id: item.invocation_id,
              acknowledge_duplicate_risk: true,
            })
          }
        >
          Start anyway
        </Button>
        <Button
          variant="quiet"
          isDisabled={action.pending}
          onPress={() => void action.run('queue.discard', { invocation_id: item.invocation_id })}
        >
          Discard
        </Button>
      </div>
      <ErrorLine error={action.error} />
    </InboxCardFrame>
  );
}

/** What an Earlier item was about: its question, else its title. */
function earlierTitle(item: InboxItem): string {
  return item.intervention?.request?.description ?? item.title;
}

/** Decided and expired consents, newest first. */
export function EarlierList({ items }: { readonly items: readonly InboxItem[] }): ReactNode {
  return (
    <ul data-part="earlier" className="flex flex-col">
      {items.map((item) => (
        <li
          key={item.item_id}
          data-item={item.item_id}
          className="grid grid-cols-[7rem_minmax(0,1fr)_auto] items-baseline gap-3 border-t border-rule py-2.5 first:border-t-0"
        >
          <span className="text-caption font-semibold text-ink-2">{earlierWord(item)}</span>
          <span className="min-w-0 text-caption text-ink">
            {earlierTitle(item)}
            {item.run_id === null ? null : (
              <>
                {' · '}
                <RouterLink
                  to="/runs/$runId"
                  params={{ runId: item.run_id }}
                  className="type-engine text-ink-2 underline underline-offset-2"
                >
                  {item.run_id}
                </RouterLink>
              </>
            )}
          </span>
          <span data-volatile="" className="text-caption text-ink-2">
            {earlierDate(item.raised_at)}
          </span>
        </li>
      ))}
    </ul>
  );
}
