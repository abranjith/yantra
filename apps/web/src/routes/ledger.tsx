/**
 * The Ledger (`/runs`, FEAT-066 TASK-003): every run Yantra has recorded,
 * including CLI and daemon runs, laid out as Interface Study 02 `Ledger`
 * draws it (FEAT-073 TASK-006).
 *
 * - **In progress** lists runs that have not ended: what each is doing, how
 *   long it has run, and the one thing to do next (Review when it needs you).
 * - **History** is a virtualized, cursor-paged Drshya Table, newest first,
 *   grouped by day (Today, Yesterday, Earlier this week, then each date):
 *   the outcome in a word, the goal over its run ID, when, how long, cost.
 * - Selecting a row (click, Enter or Space) shows what the run found in the
 *   preview pane beside it and writes `?selected=<run id>`; it never
 *   navigates. A double click, or Open result in the pane, opens the result.
 * - Filters (outcome chips, mode, when, text) live in the URL search params,
 *   written 250 ms after the last change, so a filtered view is a shareable
 *   in-app URL and survives a reload.
 * - New runs arrive through `runs.changed` without a reload and are announced
 *   in a polite live region; focus never moves.
 */

import { createRoute, Link as RouterLink, useNavigate } from '@tanstack/react-router';
import type {
  LedgerActiveRun,
  LedgerDisplayedState,
  LedgerMode,
  LedgerOutcomeFilter,
  ListRunItem,
} from '@yantra/protocol';
import {
  Bindu,
  Button,
  buttonStyles,
  cn,
  DISPLAYED_STATE_LABELS,
  OutcomeBadge,
  Select,
  Table,
  TextField,
  type BinduState,
  type TableColumn,
  type TableLoadState,
} from '@yantra/ui';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { rootRoute } from '../app/root-route.js';
import { useRunLedger, useRunsChangeInvalidation, type LedgerFilters } from '../data/runs.js';
import {
  formatCost,
  formatDuration,
  formatTimestamp,
  formatWhen,
  NOT_RECORDED,
} from '../features/format.js';
import {
  groupByDay,
  isDayHeading,
  localDay,
  type DayHeading,
} from '../features/ledger/group-by-day.js';
import { LedgerPreview } from '../features/ledger/LedgerPreview.js';
import { OutcomeChips } from '../features/ledger/OutcomeChips.js';
import { formatElapsed, useElapsed } from '../features/live/tick-clock.js';

/** How long after the last filter change the URL is written. */
export const FILTER_DEBOUNCE_MS = 250;

/** The outcome filter choices: protocol ids, plain labels. */
export const OUTCOME_FILTERS: readonly {
  readonly id: LedgerOutcomeFilter;
  readonly label: string;
}[] = [
  { id: 'fulfilled', label: 'Fulfilled' },
  { id: 'partial', label: 'Partial' },
  { id: 'handoff', label: 'Handoff' },
  { id: 'failed', label: 'Failed' },
  { id: 'aborted', label: 'Aborted' },
  { id: 'unknown', label: 'Not recorded' },
];

const MODES: readonly { readonly id: LedgerMode; readonly label: string }[] = [
  { id: 'ask', label: 'Ask' },
  { id: 'research', label: 'Research' },
  { id: 'do', label: 'Do' },
  { id: 'run', label: 'Run' },
];
const ANY_MODE = 'any';
const DAY = /^\d{4}-\d{2}-\d{2}$/u;

/** Rows hold the goal over its run ID. */
const ROW_HEIGHT = 56;

/** Rows shown before History scrolls (and pages in more as it does). */
const VISIBLE_ROWS = 10;

/** History fits its rows, up to {@link VISIBLE_ROWS}; the header is one row tall. */
export function historyHeight(rows: number): string {
  const shown = Math.min(Math.max(rows, 1), VISIBLE_ROWS);
  return `${String((shown + 1) * ROW_HEIGHT + 2)}px`;
}

/** The Ledger's URL search params. */
export interface LedgerSearch {
  readonly outcome?: string;
  readonly mode?: string;
  readonly since?: string;
  readonly until?: string;
  readonly q?: string;
  /** The run shown in the preview pane. */
  readonly selected?: string;
}

/** A run id as the URL may carry it. */
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/u;

/** Keeps only well-formed search params; anything else is dropped, never an error. */
export function parseLedgerSearch(search: Record<string, unknown>): LedgerSearch {
  const text = (value: unknown): string | undefined =>
    typeof value === 'string' && value.length > 0 ? value : undefined;
  const outcome = text(search.outcome)
    ?.split(',')
    .filter((word) => OUTCOME_FILTERS.some((choice) => choice.id === word))
    .join(',');
  const mode = text(search.mode);
  const since = text(search.since);
  const until = text(search.until);
  const q = text(search.q)?.slice(0, 200);
  const selected = text(search.selected);
  return {
    ...(outcome === undefined || outcome.length === 0 ? {} : { outcome }),
    ...(mode !== undefined && MODES.some((choice) => choice.id === mode) ? { mode } : {}),
    ...(since !== undefined && DAY.test(since) ? { since } : {}),
    ...(until !== undefined && DAY.test(until) ? { until } : {}),
    ...(q === undefined ? {} : { q }),
    ...(selected !== undefined && RUN_ID.test(selected) ? { selected } : {}),
  };
}

/** The query filters a search describes. */
export function filtersFromSearch(search: LedgerSearch): LedgerFilters {
  return {
    ...(search.outcome === undefined
      ? {}
      : { outcome: search.outcome.split(',') as LedgerOutcomeFilter[] }),
    ...(search.mode === undefined ? {} : { mode: search.mode as LedgerMode }),
    ...(search.since === undefined ? {} : { since: search.since }),
    ...(search.until === undefined ? {} : { until: search.until }),
    ...(search.q === undefined ? {} : { text: search.q }),
  };
}

/** The search params for a set of filters (the inverse of {@link filtersFromSearch}). */
export function searchFromFilters(filters: LedgerFilters): LedgerSearch {
  return parseLedgerSearch({
    outcome: filters.outcome?.join(','),
    mode: filters.mode,
    since: filters.since,
    until: filters.until,
    q: filters.text,
  });
}

function hasFilters(search: LedgerSearch): boolean {
  return Object.keys(search).some((key) => key !== 'selected');
}

/** The When choices: a start day computed from today, or any time. */
export type WhenChoice = 'any' | 'today' | 'week' | 'month' | 'custom';

/** The first local day of a When choice, as `YYYY-MM-DD`. */
export function whenSince(choice: 'today' | 'week' | 'month', now: Date = new Date()): string {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (choice === 'week') start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  if (choice === 'month') start.setDate(1);
  return localDay(start);
}

/** Which When choice a search describes ("custom" for dates no choice makes). */
export function whenOf(search: LedgerSearch, now: Date = new Date()): WhenChoice {
  if (search.since === undefined && search.until === undefined) return 'any';
  if (search.until !== undefined) return 'custom';
  for (const choice of ['today', 'week', 'month'] as const) {
    if (search.since === whenSince(choice, now)) return choice;
  }
  return 'custom';
}

/** The run count's tail for a When choice: "this week", "today"… */
const WHEN_PHRASES: Readonly<Record<WhenChoice, string>> = {
  any: '',
  today: ' today',
  week: ' this week',
  month: ' this month',
  custom: ' in these dates',
};

/** "12 runs this week", "1 run today", "50+ runs". */
export function runCountText(count: number, more: boolean, when: WhenChoice): string {
  return `${String(count)}${more ? '+' : ''} run${count === 1 && !more ? '' : 's'}${WHEN_PHRASES[when]}`;
}

/** A mode in the label voice, or a dash. */
function ModeLabel({ mode }: { readonly mode: LedgerMode | undefined }): ReactNode {
  const label = MODES.find((choice) => choice.id === mode)?.label;
  return label === undefined ? (
    <span className="text-ink-3">{NOT_RECORDED}</span>
  ) : (
    <span className="type-label text-ink-2">{label}</span>
  );
}

/** The goal over the run ID. A workflow run's goal is the workflow's name, in the engine voice. */
function GoalCell({ run }: { readonly run: ListRunItem }): ReactNode {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span
        data-part="goal"
        title={run.workflowName}
        className={cn(
          'truncate text-ink',
          run.taskType === 'run' ? 'type-engine text-caption' : 'font-medium',
        )}
      >
        {run.workflowName}
      </span>
      {/* ink-2, not ink-3: it must stay readable on the selected row's tint. */}
      <span className="truncate type-engine text-micro text-ink-2">{run.runId}</span>
    </span>
  );
}

/** When a run started, as a person says it; the full time on hover. */
function Started({ at }: { readonly at: string }): ReactNode {
  return (
    <time dateTime={at} title={formatTimestamp(at)} data-volatile>
      {formatWhen(at)}
    </time>
  );
}

const COLUMNS: readonly TableColumn<ListRunItem>[] = [
  {
    id: 'outcome',
    header: 'Outcome',
    width: 136,
    cell: (run) => (
      <OutcomeBadge
        status={run.status}
        taskOutcome={run.taskOutcome}
        executionState={run.executionState}
        wording="plain"
      />
    ),
  },
  { id: 'goal', header: 'Goal', isRowHeader: true, cell: (run) => <GoalCell run={run} /> },
  { id: 'mode', header: 'Mode', width: 116, cell: (run) => <ModeLabel mode={run.taskType} /> },
  { id: 'started', header: 'Started', width: 120, cell: (run) => <Started at={run.startedAt} /> },
  {
    id: 'duration',
    header: 'Took',
    width: 112,
    align: 'end',
    voice: 'engine',
    cell: (run) => formatDuration(run.durationMs),
  },
  {
    id: 'cost',
    header: 'Cost',
    width: 72,
    align: 'end',
    voice: 'engine',
    cell: (run) => formatCost(run.costUsd),
  },
];

/** The header (title, sentence, search) and the filter row, sharing one debounced draft. */
function LedgerControls({
  search,
  onChange,
  runCount,
}: {
  readonly search: LedgerSearch;
  readonly onChange: (next: LedgerSearch) => void;
  /** "12 runs this week", for the loaded rows. */
  readonly runCount: (when: WhenChoice) => string;
}): ReactNode {
  const [draft, setDraft] = useState<LedgerSearch>(search);
  const committed = useRef(JSON.stringify(search));
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // The URL changed from outside (back, a shared link, a selection): show what it says.
  useEffect(() => {
    const incoming = JSON.stringify(search);
    if (incoming !== committed.current) {
      committed.current = incoming;
      setDraft(search);
    }
  }, [search]);

  // Write the URL once the filters have been still for 250 ms.
  useEffect(() => {
    const serialized = JSON.stringify(draft);
    if (serialized === committed.current) return undefined;
    const timer = window.setTimeout(() => {
      committed.current = serialized;
      onChangeRef.current(draft);
    }, FILTER_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [draft]);

  const update = (patch: Partial<Record<keyof LedgerSearch, string | undefined>>): void => {
    setDraft((current) => parseLedgerSearch({ ...current, ...patch }));
  };
  const when = whenOf(draft);

  return (
    <form
      role="search"
      aria-label="Filter runs"
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
      }}
    >
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="flex flex-col gap-1">
          <h1 className="type-headline text-ink">Ledger</h1>
          <p className="text-ink-2">Every run, newest first. Select one to see what it found.</p>
        </div>
        <TextField
          label="Search goals"
          labelHidden
          type="search"
          className="w-80 max-w-full"
          placeholder="Search goals and workflows"
          value={draft.q ?? ''}
          onChange={(value) => {
            update({ q: value });
          }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <OutcomeChips
          value={draft.outcome}
          onChange={(outcome) => {
            update({ outcome });
          }}
        />
        <span aria-hidden="true" className="hidden h-6 w-px bg-rule sm:block" />
        <Select
          label="Mode"
          labelHidden
          size="sm"
          className="w-36"
          options={[{ id: ANY_MODE, label: 'Any mode' }, ...MODES]}
          selectedKey={draft.mode ?? ANY_MODE}
          onSelectionChange={(key) => {
            update({ mode: key === ANY_MODE || key === null ? undefined : String(key) });
          }}
        />
        <Select
          label="When"
          labelHidden
          size="sm"
          className="w-36"
          options={[
            { id: 'any', label: 'Any time' },
            { id: 'today', label: 'Today' },
            { id: 'week', label: 'This week' },
            { id: 'month', label: 'This month' },
            ...(when === 'custom' ? [{ id: 'custom', label: 'These dates' }] : []),
          ]}
          selectedKey={when}
          onSelectionChange={(key) => {
            if (key === 'today' || key === 'week' || key === 'month') {
              update({ since: whenSince(key), until: undefined });
            } else if (key === 'any') {
              update({ since: undefined, until: undefined });
            }
          }}
        />
        <span className="flex-1" />
        <span data-part="run-count" className="text-caption text-ink-2">
          {runCount(whenOf(search))}
        </span>
      </div>
    </form>
  );
}

/** A displayed state that means the run waits on you. */
function needsYou(state: LedgerDisplayedState): boolean {
  return state === 'waiting_for_you' || state === 'needs_review';
}

/** A displayed state that means Yantra cannot tell how the run is doing. */
function inDoubt(state: LedgerDisplayedState): boolean {
  return (
    state === 'start_outcome_unknown' ||
    state === 'worker_not_responding' ||
    state === 'unknown_owner'
  );
}

function binduFor(state: LedgerDisplayedState): BinduState {
  if (needsYou(state)) return 'needs_you';
  return state === 'running' ? 'acting' : 'live';
}

/** What an in-progress run is doing, in words. */
export function activeStatusLine(state: LedgerDisplayedState): string {
  const label = DISPLAYED_STATE_LABELS[state];
  const said = `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
  if (state === 'waiting_for_you') return `${said} · answer it in the Inbox`;
  if (state === 'needs_review') return `${said} · its settings changed since you started it`;
  return said;
}

function ActiveCard({ run }: { readonly run: LedgerActiveRun }): ReactNode {
  const elapsed = useElapsed(run.startedAt, null);
  const waiting = needsYou(run.displayedState);
  return (
    <li
      className={cn(
        'flex flex-wrap items-center gap-x-5 gap-y-2 rounded-control border bg-surface px-4 py-3.5',
        waiting ? 'border-signal-needs-you' : 'border-rule',
      )}
    >
      <Bindu
        state={binduFor(run.displayedState)}
        label={`Run status: ${DISPLAYED_STATE_LABELS[run.displayedState]}`}
      />
      <span className="w-20">
        <ModeLabel mode={run.taskType} />
      </span>
      <span className="flex min-w-0 flex-[1_1_20rem] flex-col">
        <RouterLink
          to="/runs/$runId"
          params={{ runId: run.runId }}
          className="truncate font-medium text-ink hover:underline focus-visible:outline-2 focus-visible:outline-accent"
        >
          {run.workflowName}
        </RouterLink>
        <span
          className={cn(
            'text-caption',
            waiting
              ? 'font-semibold text-signal-needs-you-ink'
              : inDoubt(run.displayedState)
                ? 'text-signal-partial-ink'
                : 'text-ink-3',
          )}
        >
          {activeStatusLine(run.displayedState)}
        </span>
      </span>
      <span className="w-16 text-right type-engine text-caption text-ink-2">
        <span className="sr-only">Running for </span>
        {elapsed === null ? NOT_RECORDED : formatElapsed(elapsed)}
      </span>
      {waiting ? (
        <RouterLink to="/inbox" className={buttonStyles({ size: 'sm', variant: 'primary' })}>
          Review
        </RouterLink>
      ) : (
        <RouterLink
          to="/runs/$runId"
          params={{ runId: run.runId }}
          className={buttonStyles({ size: 'sm', variant: 'secondary' })}
        >
          Open
        </RouterLink>
      )}
    </li>
  );
}

function InProgress({ runs }: { readonly runs: readonly LedgerActiveRun[] }): ReactNode {
  return (
    <section aria-labelledby="ledger-active" className="flex flex-col gap-3">
      <div className="flex items-baseline gap-2.5">
        <h2 id="ledger-active" className="type-section text-ink">
          In progress
        </h2>
        {runs.length === 0 ? null : (
          <span className="type-engine text-caption text-ink-3">{runs.length}</span>
        )}
      </div>
      {runs.length === 0 ? (
        <p className="text-ink-2">No runs in progress.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {runs.map((run) => (
            <ActiveCard key={run.runId} run={run} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** The Ledger page for one set of search params. */
export function LedgerView({
  search,
  onSearchChange,
}: {
  readonly search: LedgerSearch;
  readonly onSearchChange: (next: LedgerSearch) => void;
}): ReactNode {
  const filters = useMemo(() => filtersFromSearch(search), [search]);
  const ledger = useRunLedger(filters);
  const announcement = useRunsChangeInvalidation();
  const navigate = useNavigate();

  const loadState: TableLoadState = ledger.isFetchingNextPage
    ? 'loading'
    : ledger.isFetchNextPageError
      ? 'error'
      : ledger.hasNextPage
        ? 'idle'
        : 'exhausted';

  const grouped = useMemo(
    () => groupByDay(ledger.rows, (run: ListRunItem) => run.startedAt),
    [ledger.rows],
  );
  const selectedRun =
    search.selected === undefined
      ? null
      : (ledger.rows.find((run) => run.runId === search.selected) ?? null);
  const select = (runId: string | null): void => {
    onSearchChange(parseLedgerSearch({ ...search, selected: runId ?? undefined }));
  };

  return (
    <div className="flex flex-col gap-7">
      <LedgerControls
        search={search}
        onChange={(next) => {
          // Filtering keeps the selection; the pane says so if it is filtered out.
          onSearchChange(parseLedgerSearch({ ...next, selected: search.selected }));
        }}
        runCount={(when) => runCountText(ledger.rows.length, ledger.hasNextPage, when)}
      />
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
      {ledger.source === 'files' ? (
        <p role="note" className="text-ink-2">
          History index unavailable — showing runs from files only. Run `yantra doctor` to rebuild
          the index.
        </p>
      ) : null}
      {ledger.scanTruncated ? (
        <p role="note" className="text-ink-2">
          Showing the newest runs; refine filters to search further.
        </p>
      ) : null}
      <InProgress runs={ledger.active} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(22.5rem,27.5rem)]">
        <section aria-labelledby="ledger-history" className="flex min-w-0 flex-col gap-3">
          <h2 id="ledger-history" className="sr-only">
            History
          </h2>
          {ledger.isError && ledger.data === undefined ? (
            <div className="flex items-center gap-3">
              <p className="text-signal-failed-ink">Couldn’t load runs.</p>
              <Button
                size="sm"
                icon="action.retry"
                onPress={() => {
                  void ledger.refetch();
                }}
              >
                Retry
              </Button>
            </div>
          ) : (
            <Table<ListRunItem | DayHeading>
              aria-labelledby="ledger-history"
              columns={COLUMNS as unknown as readonly TableColumn<ListRunItem | DayHeading>[]}
              rows={grouped}
              getRowKey={(row) => (isDayHeading(row) ? row.key : row.runId)}
              isGroupRow={isDayHeading}
              renderGroupRow={(row) =>
                isDayHeading(row) ? (
                  <span
                    {...(row.label === 'Today' || row.label === 'Yesterday'
                      ? {}
                      : { 'data-volatile': '' })}
                  >
                    {row.label}
                  </span>
                ) : null
              }
              rowHeight={ROW_HEIGHT}
              height={historyHeight(grouped.length + (ledger.hasNextPage ? VISIBLE_ROWS : 0))}
              // The first page shows the empty state's "Loading runs…", not a load-more row.
              loadState={ledger.isPending ? 'exhausted' : loadState}
              onLoadMore={() => {
                // A second call while a page is in flight joins it, never refetches.
                if (ledger.hasNextPage) void ledger.fetchNextPage({ cancelRefetch: false });
              }}
              selectionMode="single"
              selectedKey={search.selected ?? null}
              onSelectionChange={select}
              onRowAction={(runId) => {
                void navigate({ to: '/runs/$runId', params: { runId } });
              }}
              emptyState={
                ledger.isPending
                  ? 'Loading runs…'
                  : hasFilters(search)
                    ? 'No runs match these filters.'
                    : 'No runs yet.'
              }
            />
          )}
        </section>
        <div className="lg:sticky lg:top-6">
          <LedgerPreview runId={search.selected ?? null} run={selectedRun} />
        </div>
      </div>
    </div>
  );
}

function LedgerPage(): ReactNode {
  const search = ledgerRoute.useSearch();
  const navigate = useNavigate({ from: '/runs' });
  return (
    <LedgerView
      search={search}
      onSearchChange={(next) => {
        void navigate({ search: next, replace: true });
      }}
    />
  );
}

/** `/runs`. */
export const ledgerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/runs',
  validateSearch: parseLedgerSearch,
  component: LedgerPage,
});
