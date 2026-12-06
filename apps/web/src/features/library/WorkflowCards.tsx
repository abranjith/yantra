/**
 * Library › Workflows (FEAT-073 TASK-009, Interface Study 02 `Library`): one
 * card per saved workflow in place of the generated table.
 *
 * - Each card: the name (mono) and description; "Asks for" the declared
 *   params; "Last run" with its outcome dot and when; "Schedule" in words
 *   with what comes next; the step count.
 * - Actions: Run (Mission in Run mode with this workflow; hover or focus
 *   shows `yantra run <name> -p k=v…`), Schedule or Edit schedule (the
 *   generated `schedule` form, filled in), View steps (`yantra show <name>`).
 * - The toolbar: what a workflow is, "Save one from a run" (the Ledger's
 *   fulfilled Do runs), and a find field over names and descriptions.
 *
 * The page's reads stay the `workflows` surface definition's, so parity and
 * the command palette (`?do=lint`) are unchanged.
 */

import { useQuery } from '@tanstack/react-query';
import { Link as RouterLink, useNavigate } from '@tanstack/react-router';
import type { ListWorkflowItem, RunLedgerPage, ScheduleRow, ShowResult } from '@yantra/protocol';
import { findLeaf } from '@yantra/protocol/commands';
import {
  Button,
  buttonStyles,
  cn,
  Dialog,
  DialogTrigger,
  TextField,
  Tooltip,
  TooltipTrigger,
} from '@yantra/ui';
import { useId, useState, type ReactNode } from 'react';

import { GeneratedForm } from '../../generated/GeneratedForm.js';
import { listWorkflows, readDocument, readFailure } from '../../generated/read-document.js';
import { useRpc } from '../../host/app-rpc.js';
import { useWorkflowParams } from '../composer/run-mode.js';
import { OUTCOME_CHIPS } from '../ledger/OutcomeChips.js';

import {
  lastRunWords,
  matchesFind,
  runTwinText,
  scheduleFor,
  scheduleParts,
  type LastRunWords,
} from './workflow-cards-model.js';

/** What a workflow is, over the cards. */
export const WORKFLOWS_INTRO =
  'A workflow replays the exact path a fulfilled Do run took, with no model. Save one from any fulfilled Do run.';

/** The dot of each Last run outcome: the Ledger chips' shapes, so it never reads by color alone. */
export function dotFor(outcome: LastRunWords['outcome']): string {
  if (outcome === 'never') return 'size-2 rounded-full border border-ink-3';
  const id = outcome === 'other' ? 'unknown' : outcome;
  return OUTCOME_CHIPS.find((chip) => chip.id === id)?.dot ?? 'size-2 rounded-full bg-ink-3';
}

export const OUTCOME_INK: Readonly<Record<LastRunWords['outcome'], string>> = {
  fulfilled: 'text-signal-fulfilled-ink',
  partial: 'text-signal-partial-ink',
  handoff: 'text-signal-needs-you-ink',
  failed: 'text-signal-failed-ink',
  aborted: 'text-ink-2',
  other: 'text-ink-2',
  never: 'text-ink-3',
};

/** Every saved workflow (shared with Run mode's picker). */
function useWorkflows() {
  const rpc = useRpc();
  return useQuery({
    queryKey: ['workflows'],
    queryFn: () => listWorkflows(rpc),
    staleTime: 30_000,
  });
}

/** Every registered schedule. */
export function useSchedules() {
  const rpc = useRpc();
  return useQuery({
    queryKey: ['schedules'],
    queryFn: async () => (await readDocument(rpc, { method: 'read.schedules' })) as ScheduleRow[],
    staleTime: 30_000,
  });
}

/** The newest run of `name`. */
export function useLastRun(name: string) {
  const rpc = useRpc();
  return useQuery({
    queryKey: ['workflow-last-run', name],
    queryFn: async () =>
      (await rpc.request<RunLedgerPage>('read.list', { target: 'runs', workflow: name, limit: 1 }))
        .items[0] ?? null,
    staleTime: 30_000,
  });
}

/** The workflow's steps, as `yantra show <name> --json` gives them. */
function WorkflowSteps({ name }: { readonly name: string }): ReactNode {
  const rpc = useRpc();
  const shown = useQuery({
    queryKey: ['workflow-show', name],
    queryFn: async () =>
      (await readDocument(rpc, { method: 'read.show', args: [name] })) as ShowResult,
  });
  if (shown.isPending) {
    return (
      <p role="status" className="text-ink-2">
        Loading…
      </p>
    );
  }
  if (shown.isError) {
    return (
      <p role="alert" className="text-signal-failed-ink">
        Couldn’t load the steps. {readFailure(shown.error)}
      </p>
    );
  }
  const item = shown.data.item;
  return (
    <div className="flex flex-col gap-2">
      <p className="type-engine text-caption text-ink-3">yantra show {name}</p>
      <pre className="max-h-[60vh] overflow-auto rounded-control border border-rule bg-sunken p-3 type-engine text-caption text-ink">
        {item.kind === 'workflow' ? item.yaml : JSON.stringify(item, null, 2)}
      </pre>
    </div>
  );
}

/** Schedule or Edit schedule: the `schedule` form, filled in from the workflow and its schedule. */
function ScheduleAction({
  name,
  schedule,
}: {
  readonly name: string;
  readonly schedule: ScheduleRow | undefined;
}): ReactNode {
  const command = findLeaf(['schedule']);
  if (command === undefined) return null;
  const label = schedule === undefined ? 'Schedule' : 'Edit schedule';
  return (
    <DialogTrigger>
      <Button size="sm" variant="secondary">
        {label}
      </Button>
      <Dialog title={`${label}: ${name}`}>
        <GeneratedForm
          command={command}
          cwd="/"
          initialValues={{
            'workflow-name': name,
            ...(schedule === undefined ? {} : { cron: schedule.cronExpr }),
          }}
        />
      </Dialog>
    </DialogTrigger>
  );
}

/** One workflow's card. */
export function WorkflowCard({
  workflow,
  schedule,
  schedulesPending = false,
}: {
  readonly workflow: ListWorkflowItem;
  readonly schedule: ScheduleRow | undefined;
  /** Whether the schedules are still being read. */
  readonly schedulesPending?: boolean;
}): ReactNode {
  const headingId = useId();
  const navigate = useNavigate();
  const params = useWorkflowParams(workflow.name);
  const lastRun = useLastRun(workflow.name);
  const last = lastRunWords(lastRun.data ?? undefined, workflow);
  const declared = params.data?.params ?? [];
  const twin = runTwinText(workflow.name, schedule?.params ?? {});
  const planned = scheduleParts(schedule);
  const busy = params.isPending || lastRun.isPending || schedulesPending;
  return (
    <article
      aria-labelledby={headingId}
      aria-busy={busy}
      data-workflow={workflow.name}
      className="flex flex-col gap-3 rounded-frame border border-rule bg-surface p-4.5 hover:border-rule-strong focus-within:border-rule-strong"
    >
      <h2 id={headingId} className="type-engine text-body font-semibold break-all text-ink">
        {workflow.name}
      </h2>
      {workflow.description === null || workflow.description === undefined ? null : (
        <p data-part="description" className="text-body text-ink">
          {workflow.description}
        </p>
      )}
      <dl className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-caption">
        <dt className="text-ink-3">Asks for</dt>
        <dd data-part="params" className="flex flex-wrap gap-1.5">
          {params.isPending ? (
            <span className="text-ink-3">…</span>
          ) : params.isError ? (
            <span className="text-ink-3">Not available</span>
          ) : declared.length === 0 ? (
            <span className="text-ink-2">Nothing</span>
          ) : (
            declared.map((param) => (
              <span
                key={param.key}
                className="inline-flex h-5 items-center rounded-chip border border-rule bg-sunken px-1.5 type-engine text-micro text-ink-2"
              >
                {param.key}
              </span>
            ))
          )}
        </dd>
        <dt className="text-ink-3">Last run</dt>
        <dd data-part="last-run" className="flex items-center gap-2 text-ink-2">
          {lastRun.isPending ? (
            <span className="text-ink-3">…</span>
          ) : lastRun.isError ? (
            <span className="text-ink-3">Not available</span>
          ) : (
            <>
              <span
                aria-hidden="true"
                className={cn('inline-block shrink-0', dotFor(last.outcome))}
              />
              <span className={cn('font-semibold', OUTCOME_INK[last.outcome])}>{last.word}</span>
              <span data-volatile>{last.when}</span>
            </>
          )}
        </dd>
        <dt className="text-ink-3">Schedule</dt>
        <dd data-part="schedule" className="text-ink-2">
          {schedulesPending ? (
            <span className="text-ink-3">…</span>
          ) : (
            <>
              {planned.words}
              {planned.detail === null ? null : (
                <>
                  {' · '}
                  <span data-volatile>{planned.detail}</span>
                </>
              )}
            </>
          )}
        </dd>
      </dl>
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        <TooltipTrigger>
          <Button
            size="sm"
            variant="primary"
            icon="action.play"
            onPress={() => {
              void navigate({ to: '/mission', search: { mode: 'run', goal: workflow.name } });
            }}
          >
            Run
          </Button>
          <Tooltip className="max-w-none type-engine whitespace-nowrap">{twin}</Tooltip>
        </TooltipTrigger>
        <ScheduleAction name={workflow.name} schedule={schedule} />
        <DialogTrigger>
          <Button size="sm" variant="quiet">
            View steps
          </Button>
          <Dialog title={`Steps: ${workflow.name}`} className="max-w-3xl">
            <WorkflowSteps name={workflow.name} />
          </Dialog>
        </DialogTrigger>
        <span className="flex-1" />
        <span data-part="steps" className="type-engine text-micro text-ink-3">
          {workflow.stepCount} {workflow.stepCount === 1 ? 'step' : 'steps'}
        </span>
      </div>
    </article>
  );
}

/** The toolbar's actions and the find field. */
function Toolbar({
  find,
  setFind,
}: {
  readonly find: string;
  readonly setFind: (value: string) => void;
}): ReactNode {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <p className="min-w-0 flex-[1_1_420px] text-body text-ink-2">{WORKFLOWS_INTRO}</p>
      <RouterLink
        to="/runs"
        search={{ outcome: 'fulfilled', mode: 'do' }}
        className={buttonStyles({ variant: 'secondary' })}
      >
        Save one from a run
      </RouterLink>
      <TextField
        label="Find a workflow"
        labelHidden
        type="search"
        className="w-65 max-w-full"
        placeholder="Find a workflow"
        value={find}
        onChange={setFind}
      />
    </div>
  );
}

/** The `?do=` page action (from the command palette), opened at once. */
function OpenedAction({ command: path }: { readonly command: string }): ReactNode {
  const [open, setOpen] = useState(true);
  const command = findLeaf(path.split(' '));
  if (command === undefined || !open) return null;
  return (
    <Dialog title="Check a workflow file" isOpen onOpenChange={setOpen}>
      <GeneratedForm command={command} cwd="/" />
    </Dialog>
  );
}

/** See the module comment. */
export function WorkflowCards({
  openAction,
}: {
  /** The page action whose form opens at once (`?do=lint`). */
  readonly openAction?: string | undefined;
}): ReactNode {
  const workflows = useWorkflows();
  const schedules = useSchedules();
  const [find, setFind] = useState('');
  const items = (workflows.data?.items ?? []).filter(
    (item): item is ListWorkflowItem => item.kind === 'workflow',
  );
  const shown = items.filter((item) => matchesFind(item, find));
  return (
    <div className="flex flex-col gap-5.5">
      <Toolbar find={find} setFind={setFind} />
      {workflows.isPending ? (
        <p role="status" className="text-ink-2">
          Loading…
        </p>
      ) : workflows.isError ? (
        <p role="alert" className="text-signal-failed-ink">
          Couldn’t load saved workflows. {readFailure(workflows.error)}
        </p>
      ) : items.length === 0 ? (
        <p className="rounded-control border border-rule bg-surface px-4 py-3 text-ink-2">
          No saved workflows yet. Save one from any fulfilled Do run.
        </p>
      ) : shown.length === 0 ? (
        <p role="status" className="text-ink-2">
          No workflow matches “{find.trim()}”.
        </p>
      ) : (
        <div
          data-part="workflow-cards"
          className="grid grid-cols-[repeat(auto-fill,minmax(380px,1fr))] gap-4"
        >
          {shown.map((workflow) => (
            <WorkflowCard
              key={workflow.name}
              workflow={workflow}
              schedule={scheduleFor(schedules.data ?? [], workflow.name)}
              schedulesPending={schedules.isPending}
            />
          ))}
        </div>
      )}
      {openAction === 'lint' ? <OpenedAction command="lint" /> : null}
    </div>
  );
}
