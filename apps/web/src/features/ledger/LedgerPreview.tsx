/**
 * The Ledger's preview pane (FEAT-073 TASK-006, Interface Study 02 `Ledger`):
 * what the selected run found, without leaving the Ledger.
 *
 * - Reads `read.run_result` for the selected run (React Query, keyed by run
 *   id); a newer selection cancels the earlier read.
 * - Shows the outcome, the mode and the goal (mono for a workflow run), up to
 *   six conditions or requirements with their status words, then "+N more",
 *   the run's public files as chips, and Open result, Audit and Run again or
 *   Resume, with the `yantra show <id>` twin.
 * - A run without a document shows its outcome, why it ended and how many
 *   outputs it saved. A read that fails says so, with Retry.
 */

import { useQueryClient } from '@tanstack/react-query';
import { Link as RouterLink } from '@tanstack/react-router';
import type { ListRunItem, RunResultView } from '@yantra/protocol';
import { Button, Icon, OutcomeBadge, buttonStyles, cn } from '@yantra/ui';
import { useEffect, useRef, type ReactNode } from 'react';

import { useRunResult } from '../../data/runs.js';
import { displayInvocation, InvocationTwin } from '../cockpit/cli-twin.js';
import { useMissionContext } from '../composer/Composer.js';
import { ResumeAction, useRunRecovery } from '../recovery/RecoveryActions.js';

/** Most condition rows the pane lists before "+N more". */
export const PREVIEW_ROWS = 6;

/** One condition or requirement row: its status word, its tone, its label. */
export interface PreviewRow {
  readonly status: string;
  readonly tone: 'met' | 'open' | 'failed';
  readonly label: string;
}

/** The conditions (or, for a Do run, the requirements) of a run's Brief. */
export function previewRows(view: RunResultView): readonly PreviewRow[] {
  if (view.document.kind !== 'brief' || view.document.slot.state !== 'ok') return [];
  const brief = view.document.slot.value;
  const conditions = (brief.constraints ?? []).map((condition): PreviewRow => ({
    status:
      condition.status === 'verified'
        ? 'Verified'
        : condition.status === 'violated'
          ? 'Not met'
          : 'Unverified',
    tone:
      condition.status === 'verified' ? 'met' : condition.status === 'violated' ? 'failed' : 'open',
    label: `${condition.name} ${condition.value}`,
  }));
  const requirements = (brief.requirements ?? []).map((requirement): PreviewRow => ({
    status:
      requirement.status === 'met'
        ? 'Met'
        : requirement.status === 'unmet'
          ? 'Not met'
          : 'Not needed',
    tone: requirement.status === 'met' ? 'met' : requirement.status === 'unmet' ? 'failed' : 'open',
    label: requirement.label,
  }));
  return [...conditions, ...requirements];
}

/** The run's public files, as chips: the Brief, the report, and how many captures. */
export function artifactChips(view: RunResultView): readonly string[] {
  const chips: string[] = [];
  if (view.document.kind === 'brief') chips.push('Brief');
  if (view.document.kind === 'templated_report') chips.push('Document');
  if (view.report.exists) chips.push('report.md');
  const captures = view.artifacts.filter((item) => item.path.startsWith('captures/')).length;
  if (captures > 0) chips.push(`${String(captures)} capture${captures === 1 ? '' : 's'}`);
  const outputs = view.artifacts.some((item) => item.path === 'outputs.json');
  if (outputs) chips.push('outputs.json');
  return chips;
}

const TONE_CLASS: Readonly<Record<PreviewRow['tone'], string>> = {
  met: 'text-signal-fulfilled-ink',
  open: 'text-signal-partial-ink',
  failed: 'text-signal-failed-ink',
};

function SecondAction({ runId }: { readonly runId: string }): ReactNode {
  const recovery = useRunRecovery(runId);
  const context = useMissionContext();
  const cwd = recovery.data?.run_again.cwd ?? context.data?.home ?? null;
  if (recovery.data?.resume.available === true && cwd !== null) {
    return <ResumeAction assessment={recovery.data} cwd={cwd} variant="quiet" />;
  }
  return (
    <RouterLink
      to="/mission"
      search={{ from: runId }}
      className={buttonStyles({ variant: 'quiet', size: 'sm' })}
    >
      <Icon name="action.retry" size={16} />
      Run again
    </RouterLink>
  );
}

function WhyItEnded({ view }: { readonly view: RunResultView }): ReactNode {
  const terminal = view.terminal;
  const outputs = view.artifacts.filter((item) => item.path === 'outputs.json').length;
  const lines = [
    view.outcome_reason ?? undefined,
    terminal?.message,
    terminal?.blocker,
    terminal?.safest_next_action === undefined ? undefined : `Next: ${terminal.safest_next_action}`,
  ].filter((line, index, all): line is string => {
    if (line === undefined || line === '') return false;
    return all.indexOf(line) === index;
  });
  return (
    <div data-part="no-document" className="flex flex-col gap-2">
      <h3 className="type-label text-ink-3">Why it ended</h3>
      {lines.length === 0 ? (
        <p className="text-caption text-ink-2">Nothing was recorded about how it ended.</p>
      ) : (
        lines.map((line) => (
          <p key={line} className="text-caption text-ink">
            {line}
          </p>
        ))
      )}
      <p className="text-caption text-ink-2">
        {outputs === 0 ? 'No outputs saved.' : 'Saved its outputs (outputs.json).'}
      </p>
    </div>
  );
}

function Loaded({
  run,
  view,
}: {
  readonly run: ListRunItem | null;
  readonly view: RunResultView;
}): ReactNode {
  const rows = previewRows(view);
  const shown = rows.slice(0, PREVIEW_ROWS);
  const more = rows.length - shown.length;
  const chips = artifactChips(view);
  const workflow = view.mode === 'run';
  const goal = run?.workflowName ?? view.title;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <OutcomeBadge
          status={run?.status ?? view.status}
          taskOutcome={run?.taskOutcome ?? view.task_outcome ?? undefined}
        />
        <span className="type-label text-ink-3">{view.mode === 'unknown' ? '' : view.mode}</span>
      </div>
      <h2
        id="ledger-preview-goal"
        className={cn('text-ink', workflow ? 'type-engine text-body' : 'type-section')}
      >
        {goal}
      </h2>
      {view.outcome_reason === null || view.document.kind === 'none' ? null : (
        <p data-part="outcome-reason" className="text-caption text-ink-2">
          {view.outcome_reason}
        </p>
      )}
      {view.document.kind === 'none' ? (
        <WhyItEnded view={view} />
      ) : shown.length === 0 ? null : (
        <ul data-part="conditions" className="flex flex-col gap-1.5">
          {shown.map((row, index) => (
            <li key={`${row.label}-${String(index)}`} className="flex items-baseline gap-2.5">
              <span
                className={cn('w-20 shrink-0 text-caption font-semibold', TONE_CLASS[row.tone])}
              >
                {row.status}
              </span>
              <span className="min-w-0 text-caption text-ink">{row.label}</span>
            </li>
          ))}
          {more > 0 ? (
            <li className="text-caption text-ink-2" data-part="more">
              +{more} more
            </li>
          ) : null}
        </ul>
      )}
      {chips.length === 0 ? null : (
        <ul aria-label="Files" className="flex flex-wrap gap-1.5">
          {chips.map((chip) => (
            <li
              key={chip}
              className="rounded-chip border border-rule bg-sunken px-2 py-0.5 type-engine text-micro text-ink-2"
            >
              {chip}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <RouterLink
          to="/runs/$runId"
          params={{ runId: view.run_id }}
          className={buttonStyles({ variant: 'primary', size: 'sm' })}
        >
          Open result
        </RouterLink>
        <RouterLink
          to="/runs/$runId/audit"
          params={{ runId: view.run_id }}
          className={buttonStyles({ variant: 'secondary', size: 'sm' })}
        >
          Audit
        </RouterLink>
        <SecondAction runId={view.run_id} />
      </div>
      <InvocationTwin
        invocation={displayInvocation(['show'], [view.run_id])}
        variant="bar"
        label="The same command in a terminal"
      />
    </>
  );
}

export interface LedgerPreviewProps {
  /** The selected run, or null when nothing is selected. */
  readonly runId: string | null;
  /** Its Ledger row, when it is loaded, for the status word and goal. */
  readonly run: ListRunItem | null;
}

/** See the module comment. */
export function LedgerPreview({ runId, run }: LedgerPreviewProps): ReactNode {
  const queryClient = useQueryClient();
  const previous = useRef<string | null>(null);
  useEffect(() => {
    // A newer selection cancels the earlier read.
    const earlier = previous.current;
    if (earlier !== null && earlier !== runId) {
      void queryClient.cancelQueries({ queryKey: ['run', earlier] });
    }
    previous.current = runId;
  }, [runId, queryClient]);
  return (
    <aside
      aria-label="Selected run"
      data-part="ledger-preview"
      className="flex min-w-0 flex-col gap-4 rounded-frame border border-rule bg-surface p-5"
    >
      {runId === null ? (
        <p className="text-ink-2">Select a run to see what it found.</p>
      ) : (
        <Selected key={runId} runId={runId} run={run} />
      )}
    </aside>
  );
}

function Selected({
  runId,
  run,
}: {
  readonly runId: string;
  readonly run: ListRunItem | null;
}): ReactNode {
  const result = useRunResult(runId);
  if (result.isError) {
    return (
      <div className="flex flex-col items-start gap-2" role="alert">
        <p className="text-signal-failed-ink">Couldn’t read this run.</p>
        <Button
          size="sm"
          icon="action.retry"
          onPress={() => {
            void result.refetch();
          }}
        >
          Retry
        </Button>
      </div>
    );
  }
  if (result.data === undefined) {
    return (
      <p role="status" className="text-ink-2">
        Reading the run…
      </p>
    );
  }
  return <Loaded run={run} view={result.data} />;
}
