/**
 * "Pick up where you left off" (FEAT-073 TASK-003, Interface Study 02 `Main`):
 * the three newest runs as cards under the Mission composer.
 *
 * - Each card reads `read.list` (newest first) and, for its second action,
 *   `read.run_recovery` through the shared recovery hook: Resume when the run
 *   can resume, else Run again, which opens the composer prefilled from the
 *   run (`/mission?from=<id>`, as FEAT-067 does).
 * - Times that depend on the clock are `data-volatile`.
 * - With no runs, or when the list cannot be read, the section is left out:
 *   the composer above it always works.
 */

import { useQuery } from '@tanstack/react-query';
import { Link as RouterLink } from '@tanstack/react-router';
import type { ListRunItem, RunLedgerPage } from '@yantra/protocol';
import { Icon, OutcomeBadge, buttonStyles } from '@yantra/ui';
import type { ReactNode } from 'react';

import { useRpc } from '../../host/app-rpc.js';
import { useMissionContext } from '../composer/Composer.js';
import { formatCost, formatDuration, formatWhen } from '../format.js';
import { ResumeAction, useRunRecovery } from '../recovery/RecoveryActions.js';

/** How many recent runs the Mission page shows. */
export const RECENT_RUN_COUNT = 3;

/** The mode word of a run, in the expanded uppercase voice. */
export function modeLabel(item: ListRunItem): string {
  return (item.taskType ?? 'run').toUpperCase();
}

/** "2 h ago"-free meta line: when, how long, and what it cost (or "no model"). */
export function recentRunMeta(item: ListRunItem, now: Date = new Date()): readonly string[] {
  const cost =
    item.costUsd === null || item.costUsd === undefined
      ? item.taskType === 'run'
        ? 'no model'
        : null
      : formatCost(item.costUsd);
  return [
    formatWhen(item.startedAt, now),
    formatDuration(item.durationMs),
    ...(cost === null ? [] : [cost]),
  ];
}

/** The newest runs, newest first. */
export function useRecentRuns() {
  const rpc = useRpc();
  return useQuery({
    queryKey: ['recent-runs', RECENT_RUN_COUNT],
    queryFn: () =>
      rpc.request<RunLedgerPage>('read.list', { target: 'runs', limit: RECENT_RUN_COUNT }),
    retry: false,
  });
}

function SecondAction({ item }: { readonly item: ListRunItem }): ReactNode {
  const recovery = useRunRecovery(item.runId);
  const context = useMissionContext();
  const cwd = recovery.data?.run_again.cwd ?? context.data?.home ?? null;
  if (recovery.data?.resume.available === true && cwd !== null) {
    return <ResumeAction assessment={recovery.data} cwd={cwd} variant="quiet" />;
  }
  return (
    <RouterLink
      to="/mission"
      search={{ from: item.runId }}
      className={buttonStyles({ variant: 'quiet', size: 'sm' })}
    >
      <Icon name="action.retry" size={16} />
      Run again
    </RouterLink>
  );
}

/** One recent run. */
export function RecentRunCard({ item }: { readonly item: ListRunItem }): ReactNode {
  const workflow = item.taskType === 'run';
  return (
    <article
      data-run={item.runId}
      className="flex flex-col gap-2.5 rounded-frame border border-rule bg-surface p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <OutcomeBadge status={item.status} taskOutcome={item.taskOutcome} />
        <span className="type-label text-ink-3">{modeLabel(item)}</span>
      </div>
      <p data-part="goal" className={workflow ? 'type-engine text-caption text-ink' : 'text-ink'}>
        {item.workflowName}
      </p>
      {item.outcomeReason === null || item.outcomeReason === undefined ? null : (
        <p data-part="outcome-reason" className="line-clamp-2 text-caption text-ink-2">
          {item.outcomeReason}
        </p>
      )}
      <p data-volatile className="type-engine text-micro text-ink-3">
        {recentRunMeta(item).join(' · ')}
      </p>
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        <RouterLink
          to="/runs/$runId"
          params={{ runId: item.runId }}
          className={buttonStyles({ variant: 'secondary', size: 'sm' })}
        >
          Open result
        </RouterLink>
        <SecondAction item={item} />
      </div>
    </article>
  );
}

/** See the module comment. */
export function RecentRuns(): ReactNode {
  const recent = useRecentRuns();
  const items = (recent.data?.items ?? []).slice(0, RECENT_RUN_COUNT);
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="recent-runs" className="flex w-full flex-col gap-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="recent-runs" className="type-label text-ink-3">
          Pick up where you left off
        </h2>
        <RouterLink to="/runs" className="text-caption font-semibold text-accent-ink">
          All runs in the Ledger →
        </RouterLink>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] gap-4">
        {items.map((item) => (
          <RecentRunCard key={item.runId} item={item} />
        ))}
      </div>
    </section>
  );
}
