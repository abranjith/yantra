/**
 * Library › Schedules (FEAT-073 TASK-011, Interface Study 02
 * `Library-schedules`).
 *
 * - The intro and **Schedule a workflow** (the `yantra schedule` form).
 * - The scheduler's state (`yantra daemon status`): running, or not running
 *   in Amber with Start.
 * - **Next 7 days**: each schedule's `upcoming` fires and today's fire by
 *   local day, as ran, waiting for you (linked to the Inbox) or coming up. A
 *   schedule that fires more than three times a day is one entry per day
 *   ("Every hour · 24×").
 * - **All schedules**: each with its cadence and cron, inputs, alerts, last
 *   and next fire, and Run now, Edit and Unschedule. Hovering or focusing a
 *   row shows `yantra schedule <workflow> --cron "<expr>" …`.
 */

import { useQuery } from '@tanstack/react-query';
import { Link as RouterLink, useNavigate } from '@tanstack/react-router';
import type { DaemonStatusResult, ScheduleRow } from '@yantra/protocol';
import { findLeaf } from '@yantra/protocol/commands';
import {
  Button,
  buttonStyles,
  cn,
  Dialog,
  DialogTrigger,
  Tooltip,
  TooltipTrigger,
  type TwinShell,
} from '@yantra/ui';
import { useId, useState, type ReactNode } from 'react';

import { commandTemplate } from '../../generated/command-template.js';
import { buildInvocation } from '../../generated/form-model.js';
import { GeneratedForm } from '../../generated/GeneratedForm.js';
import { readDocument, readFailure } from '../../generated/read-document.js';
import { invokeCommand } from '../../generated/use-invocation.js';
import { useRpc } from '../../host/app-rpc.js';
import { hostShell, twinText } from '../cockpit/cli-twin.js';
import { formatWhen } from '../format.js';

import { describeCron } from './cron-words.js';
import { dayDate, dayName, repeatWords, weekStrip, type FireState } from './week-strip.js';
import { lastRunWords, paramArgs } from './workflow-cards-model.js';
import { dotFor, OUTCOME_INK, useLastRun, useSchedules } from './WorkflowCards.js';

/** What a schedule is, over the page. */
export const SCHEDULES_INTRO =
  'Saved workflows that run on their own, with no model. A step that needs your consent pauses and waits in your Inbox.';

/** Where a fire is reported, in words. */
export const ALERT_WORDS: Readonly<Record<string, string>> = {
  desktop: 'Desktop',
  file: 'Write to a file',
  none: 'None',
};

/** A schedule's inputs as `k=v`, or "none". */
export function inputWords(params: Readonly<Record<string, string>>): string {
  const pairs = Object.entries(params).map(([key, value]) => `${key}=${value}`);
  return pairs.length === 0 ? 'none' : pairs.join(' ');
}

/**
 * The row's twin: `yantra schedule <wf> --cron <expr> [-p k=v…] [--notify …]`,
 * for `shell` (the computer's own by default). `--notify` is left out when it
 * is the default, desktop.
 */
export function scheduleTwinText(row: ScheduleRow, shell: TwinShell = hostShell()): string {
  return twinText(
    ['schedule'],
    [
      row.workflowName,
      '--cron',
      row.cronExpr,
      ...paramArgs(row.params),
      ...(row.notifyTarget === 'desktop' ? [] : ['--notify', row.notifyTarget]),
    ],
    shell,
  );
}

const FIRE_DOT: Readonly<Record<FireState, string>> = {
  ran: 'size-1.75 rounded-full bg-signal-fulfilled',
  waiting: 'size-1.75 bg-signal-needs-you',
  coming: 'size-1.75 rounded-full border border-ink-3',
};

const FIRE_WORDS: Readonly<Record<FireState, string>> = {
  ran: 'Ran',
  waiting: 'Waiting for you',
  coming: 'Coming up',
};

const TIME = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/** Start: the `yantra daemon start` form. */
function StartScheduler(): ReactNode {
  const command = findLeaf(['daemon', 'start']);
  if (command === undefined) return null;
  return (
    <DialogTrigger>
      <Button size="sm" variant="secondary">
        Start
      </Button>
      <Dialog title="Start the scheduler">
        <GeneratedForm command={command} cwd="/" />
      </Dialog>
    </DialogTrigger>
  );
}

/** The scheduler's state, with Start when it is not running. */
function SchedulerStatus(): ReactNode {
  const rpc = useRpc();
  const status = useQuery({
    queryKey: ['daemon-status'],
    queryFn: async () =>
      (await readDocument(rpc, { method: 'read.daemon.status' })) as DaemonStatusResult,
  });
  if (status.isPending) {
    return (
      <p role="status" className={STATUS}>
        Checking the scheduler…
      </p>
    );
  }
  if (status.isError) {
    return (
      <p role="alert" className={cn(STATUS, 'text-signal-failed-ink')}>
        Couldn’t read the scheduler’s state. {readFailure(status.error)}
      </p>
    );
  }
  const running = status.data.running;
  return (
    <div
      role="status"
      data-part="scheduler"
      data-running={running}
      className={cn(STATUS, running ? '' : 'border-signal-partial')}
    >
      <span
        aria-hidden="true"
        className={cn(
          'size-2.25 shrink-0 rounded-full',
          running ? 'bg-signal-fulfilled' : 'bg-signal-partial',
        )}
      />
      {running ? (
        <>
          <span className="font-semibold text-ink">The scheduler is running</span>
          <span className="text-ink-3">It runs schedules even when this window is closed.</span>
        </>
      ) : (
        <>
          <span className="font-semibold text-signal-partial-ink">
            The scheduler is not running
          </span>
          <span className="text-ink-3">Schedules will not fire until it starts.</span>
        </>
      )}
      <span className="flex-1" />
      {running ? null : <StartScheduler />}
      <RouterLink to="/daemon" className="text-caption font-semibold text-accent-ink">
        Settings › Daemon
      </RouterLink>
    </div>
  );
}

const STATUS =
  'flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded-frame border border-rule bg-surface px-4 py-3 text-body';

/** "Next 7 days". */
function WeekStrip({ rows }: { readonly rows: readonly ScheduleRow[] }): ReactNode {
  const headingId = useId();
  const days = weekStrip(rows);
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2.5">
      <h2 id={headingId} className="type-label text-ink-3">
        Next 7 days
      </h2>
      <div className="overflow-x-auto">
        <ol
          data-part="week-strip"
          className="grid min-w-235 grid-cols-[repeat(7,minmax(130px,1fr))] gap-2"
        >
          {days.map((day) => (
            <li
              key={day.key}
              data-today={day.today}
              aria-label={`${dayName(day)} ${dayDate(day)}`}
              className={cn(
                'flex min-h-28 flex-col gap-1.5 rounded-control border p-2.5',
                day.today ? 'border-accent bg-accent-soft' : 'border-rule bg-surface',
              )}
            >
              <span className="flex items-baseline gap-1.5">
                {/* A weekday moves with the date; "Today" does not. */}
                <b
                  data-volatile={day.today ? undefined : true}
                  className="text-caption font-semibold text-ink"
                >
                  {dayName(day)}
                </b>
                <span data-volatile className="type-engine text-micro text-ink-3">
                  {dayDate(day)}
                </span>
              </span>
              <ul className="flex flex-col gap-1.5">
                {day.fires.map((fire) => {
                  const content = (
                    <>
                      <span aria-hidden="true" className={cn('shrink-0', FIRE_DOT[fire.state])} />
                      <span data-volatile className="text-ink-3">
                        {TIME.format(fire.at)}
                      </span>
                      <span className="truncate">{fire.workflowName}</span>
                      <span className="sr-only">, {FIRE_WORDS[fire.state]}</span>
                    </>
                  );
                  return (
                    <li
                      key={`${fire.scheduleId}@${String(fire.at.getTime())}`}
                      data-state={fire.state}
                      className="type-engine text-micro text-ink-2"
                    >
                      {fire.state === 'waiting' ? (
                        <RouterLink
                          to="/inbox"
                          className="flex items-center gap-1.5 hover:underline"
                        >
                          {content}
                        </RouterLink>
                      ) : (
                        <span className="flex items-center gap-1.5">{content}</span>
                      )}
                    </li>
                  );
                })}
                {day.repeats.map((repeat) => (
                  <li
                    key={`${repeat.scheduleId}@repeat`}
                    data-state="coming"
                    data-part="repeat"
                    className="type-engine text-micro text-ink-2"
                  >
                    <span className="flex items-center gap-1.5">
                      <span aria-hidden="true" className={cn('shrink-0', FIRE_DOT.coming)} />
                      <span data-volatile className="text-ink-3">
                        {repeatWords(repeat)}
                      </span>
                      <span className="truncate">{repeat.workflowName}</span>
                      <span className="sr-only">, {FIRE_WORDS.coming}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1.5 text-caption text-ink-3">
        {(['ran', 'waiting', 'coming'] as const).map((state) => (
          <span key={state} className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={FIRE_DOT[state]} />
            {FIRE_WORDS[state]}
          </span>
        ))}
      </p>
    </section>
  );
}

/** Last: waiting for you, the latest run of the workflow, or nothing yet. */
function LastFire({ row }: { readonly row: ScheduleRow }): ReactNode {
  const lastRun = useLastRun(row.workflowName);
  if (row.pendingConfirmation) {
    return (
      <>
        <dd className="flex items-center gap-1.5">
          <span aria-hidden="true" className={FIRE_DOT.waiting} />
          <span className="font-semibold text-signal-needs-you-ink">Waiting for you</span>
        </dd>
        <dd data-volatile className="text-caption text-ink-3">
          {formatWhen(row.lastFireAt)}
        </dd>
      </>
    );
  }
  if (lastRun.isPending) return <dd className="text-ink-3">…</dd>;
  if (lastRun.isError) return <dd className="text-ink-3">Not available</dd>;
  if (lastRun.data === null) return <dd className="text-ink-3">Not run yet</dd>;
  const last = lastRunWords(lastRun.data, {
    kind: 'workflow',
    name: row.workflowName,
    stepCount: 0,
    securityClass: 'public',
    modifiedAt: row.createdAt,
  });
  return (
    <>
      <dd className="flex items-center gap-1.5">
        <span aria-hidden="true" className={cn('inline-block shrink-0', dotFor(last.outcome))} />
        <span className={cn('font-semibold', OUTCOME_INK[last.outcome])}>{last.word}</span>
      </dd>
      <dd data-volatile className="text-caption text-ink-3">
        {last.when}
      </dd>
    </>
  );
}

/** Run now: `yantra run <workflow>` with the schedule's params, then follow it on Mission. */
function RunNow({ row }: { readonly row: ScheduleRow }): ReactNode {
  const rpc = useRpc();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const command = findLeaf(['run']);
  if (command === undefined) return null;
  const params = Object.entries(row.params).map(([key, value]) => `${key}=${value}`);
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        isPending={busy}
        onPress={() => {
          setBusy(true);
          setProblem(null);
          invokeCommand(
            rpc,
            buildInvocation(command, { 'workflow-name': row.workflowName, params }, '/'),
          )
            .then((summary) =>
              navigate({
                to: '/mission/invocations/$invocationId',
                params: { invocationId: summary.invocation_id },
              }),
            )
            .catch((error: unknown) => {
              setProblem(error instanceof Error ? error.message : String(error));
            })
            .finally(() => {
              setBusy(false);
            });
        }}
      >
        Run now
      </Button>
      {problem === null ? null : (
        <p role="alert" className="basis-full text-caption text-signal-failed-ink">
          {problem}
        </p>
      )}
    </>
  );
}

/** A command's generated form in a dialog. */
function FormAction({
  path,
  label,
  title,
  initialValues,
  variant,
}: {
  readonly path: readonly string[];
  readonly label: string;
  readonly title: string;
  readonly initialValues: Readonly<Record<string, string | readonly string[]>>;
  readonly variant: 'secondary' | 'quiet';
}): ReactNode {
  const command = findLeaf(path);
  if (command === undefined) return null;
  return (
    <DialogTrigger>
      <Button size="sm" variant={variant}>
        {label}
      </Button>
      <Dialog title={title}>
        <GeneratedForm command={command} cwd="/" initialValues={initialValues} />
      </Dialog>
    </DialogTrigger>
  );
}

/** One schedule. */
function ScheduleItem({ row }: { readonly row: ScheduleRow }): ReactNode {
  const twinId = useId();
  return (
    <li
      data-schedule={row.workflowName}
      aria-describedby={twinId}
      className="group flex flex-wrap items-center gap-x-6 gap-y-2.5 border-t border-rule px-4.5 py-4 first:border-t-0 hover:bg-ink/3 focus-within:bg-ink/3"
    >
      <div className="min-w-0 flex-[1_1_260px]">
        <p className="type-engine text-body font-semibold break-all text-ink">{row.workflowName}</p>
        <p className="text-body text-ink">
          {describeCron(row.cronExpr)}{' '}
          <span className="ml-1 type-engine text-micro text-ink-3">{row.cronExpr}</span>
        </p>
      </div>
      <dl className="grid min-w-0 flex-[2_1_460px] grid-cols-4 gap-x-4 gap-y-1 text-caption">
        <div>
          <dt className="text-micro text-ink-3">Inputs</dt>
          <dd data-part="inputs" className="type-engine text-micro break-words text-ink-2">
            {inputWords(row.params)}
          </dd>
        </div>
        <div>
          <dt className="text-micro text-ink-3">Alerts</dt>
          <dd className="text-ink-2">{ALERT_WORDS[row.notifyTarget] ?? row.notifyTarget}</dd>
        </div>
        <div data-part="last">
          <dt className="text-micro text-ink-3">Last</dt>
          <LastFire row={row} />
        </div>
        <div>
          <dt className="text-micro text-ink-3">Next</dt>
          <dd data-volatile className="text-ink">
            {!row.enabled ? 'Paused' : formatWhen(row.nextFireAt)}
          </dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-1.5">
        {row.pendingConfirmation ? (
          <RouterLink
            to="/inbox"
            className={cn(
              buttonStyles({ variant: 'secondary', size: 'sm' }),
              'border-signal-needs-you text-signal-needs-you-ink',
            )}
          >
            Answer in Inbox
          </RouterLink>
        ) : null}
        <RunNow row={row} />
        <FormAction
          path={['schedule']}
          label="Edit"
          title={`Edit schedule: ${row.workflowName}`}
          variant="secondary"
          initialValues={{
            'workflow-name': row.workflowName,
            cron: row.cronExpr,
            params: Object.entries(row.params).map(([key, value]) => `${key}=${value}`),
            notify: row.notifyTarget,
          }}
        />
        <FormAction
          path={['unschedule']}
          label="Unschedule"
          title={`Unschedule ${row.workflowName}`}
          variant="quiet"
          initialValues={{ id: row.id }}
        />
      </div>
      <code
        id={twinId}
        aria-label="The same command in a terminal"
        data-part="twin"
        className="hidden basis-full items-center gap-2 rounded-chip border border-rule bg-sunken px-2.5 py-1.5 type-engine text-micro break-all text-ink-2 group-focus-within:flex group-hover:flex"
      >
        {scheduleTwinText(row)}
      </code>
    </li>
  );
}

/** "Schedule a workflow": the `yantra schedule` form. */
function ScheduleAWorkflow({ defaultOpen }: { readonly defaultOpen: boolean }): ReactNode {
  const command = findLeaf(['schedule']);
  if (command === undefined) return null;
  return (
    <DialogTrigger defaultOpen={defaultOpen}>
      <TooltipTrigger>
        <Button variant="primary">Schedule a workflow</Button>
        <Tooltip className="max-w-96 type-engine">{commandTemplate(command)}</Tooltip>
      </TooltipTrigger>
      <Dialog title="Schedule a workflow">
        <GeneratedForm command={command} cwd="/" />
      </Dialog>
    </DialogTrigger>
  );
}

/** See the module comment. */
export function SchedulesView({
  openAction,
}: {
  /** `?do=schedule` opens the form at once (the command palette). */
  readonly openAction?: string | undefined;
}): ReactNode {
  const listId = useId();
  const schedules = useSchedules();
  const rows = schedules.data ?? [];
  return (
    <div className="flex flex-col gap-5.5">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <p className="min-w-0 flex-[1_1_420px] text-body text-ink-2">{SCHEDULES_INTRO}</p>
        <ScheduleAWorkflow defaultOpen={openAction === 'schedule'} />
      </div>
      <SchedulerStatus />
      {schedules.isPending ? (
        <p role="status" className="text-ink-2">
          Loading…
        </p>
      ) : schedules.isError ? (
        <p role="alert" className="text-signal-failed-ink">
          Couldn’t load schedules. {readFailure(schedules.error)}
        </p>
      ) : (
        <>
          <WeekStrip rows={rows} />
          <section aria-labelledby={listId} className="flex flex-col gap-2.5">
            <h2 id={listId} className="type-label text-ink-3">
              All schedules
            </h2>
            {rows.length === 0 ? (
              <p className="rounded-control border border-rule bg-surface px-4 py-3 text-ink-2">
                Nothing is scheduled yet. Schedule a saved workflow to run it on its own.
              </p>
            ) : (
              <ul data-part="schedule-list" className="rounded-frame border border-rule bg-surface">
                {rows.map((row) => (
                  <ScheduleItem key={row.id} row={row} />
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
