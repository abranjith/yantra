/**
 * The Ledger query (FEAT-066 TASK-002): the one function behind `yantra list`
 * and the app's `read.list`.
 *
 * Finished runs come from the history index only, `startedAt DESC, runId DESC`
 * with keyset paging and the filters ({@link HistoryStore.page}). Every
 * command that ends a run records it there, so the Ledger never scans run
 * folders and never shows a second, file-based view of history. When the
 * index cannot be read the query fails with {@link LedgerUnavailableError}.
 *
 * Runs in progress are not history yet. On the first page they come back
 * separately in `active`, from what the caller knows is running (the app
 * host's invocations, live run leases); only those runs' manifests are read,
 * for their goal and start time.
 */

import { readFile as fsReadFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  LedgerCursor,
  TaskOutcome,
  isRunId,
  type LedgerActiveRun,
  type LedgerDisplayedState,
  type LedgerMode,
  type LedgerOutcomeFilter,
  type ListRunItem,
} from '@yantra/protocol';

import type { HistoryEntry, HistoryStore } from '../index-db/history-store.js';

import { LedgerCursorError, LedgerUnavailableError } from './errors.js';

const LEDGER_MODES: ReadonlySet<string> = new Set(['ask', 'research', 'do']);
const TASK_OUTCOMES: ReadonlySet<string> = new Set(TaskOutcome.options);
const NON_TERMINAL: ReadonlySet<string> = new Set(['running', 'queued']);

/** A position in `startedAt DESC, runId DESC` order. */
export interface LedgerKey {
  readonly startedAt: string;
  readonly runId: string;
}

/** A run the caller knows is in progress (FEAT-065 invocations, FEAT-064 leases). */
export interface ActiveRun {
  readonly runId: string;
  readonly displayedState: LedgerDisplayedState;
  /** Used only when the run has no readable manifest yet. */
  readonly workflowName?: string;
  readonly startedAt?: string;
}

/** One Ledger query. */
export interface LedgerQuery {
  readonly limit: number;
  readonly before?: LedgerKey;
  readonly outcome?: readonly LedgerOutcomeFilter[];
  readonly mode?: readonly LedgerMode[];
  readonly since?: string;
  readonly until?: string;
  readonly text?: string;
  readonly workflow?: string;
  readonly status?: string;
}

/** One Ledger page. */
export interface LedgerResult {
  /** Finished runs, from the history index. */
  readonly items: readonly ListRunItem[];
  readonly next: LedgerKey | null;
  /** Runs in progress, newest first (first page only). */
  readonly active: readonly LedgerActiveRun[];
}

/** The file reads the active region makes; injected in tests. */
export interface LedgerFs {
  readFile(path: string): Promise<string>;
}

/** Node's `fs/promises`. */
export const NODE_LEDGER_FS: LedgerFs = {
  readFile: (path) => fsReadFile(path, 'utf8'),
};

export interface RunLedgerDeps {
  /** The open history index, or null when it could not be opened. */
  readonly historyStore: HistoryStore | null;
  /** The runs directory, from `runsRoot()`: where an active run's manifest is read. */
  readonly runsDir: string;
  /** Runs the caller knows are in progress (first page only). */
  readonly activeRuns?: () => Promise<readonly ActiveRun[]>;
  /** FEAT-064 reconciliation, run first exactly as `yantra list` does; failures never fail it. */
  readonly reconcile?: () => Promise<void>;
  readonly fs?: LedgerFs;
}

/** `a` sorts before `b` in `startedAt DESC, runId DESC` order (binary, as SQLite compares). */
export function compareNewestFirst(a: LedgerKey, b: LedgerKey): number {
  if (a.startedAt !== b.startedAt) return a.startedAt > b.startedAt ? -1 : 1;
  if (a.runId !== b.runId) return a.runId > b.runId ? -1 : 1;
  return 0;
}

/** Encodes a page position as an opaque, versioned cursor. */
export function encodeLedgerCursor(key: LedgerKey): string {
  const cursor: LedgerCursor = { v: 1, started_at: key.startedAt, run_id: key.runId };
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

/**
 * Decodes a cursor from {@link encodeLedgerCursor}.
 *
 * @throws {LedgerCursorError} for anything else; it never falls back to page one.
 */
export function decodeLedgerCursor(cursor: string): LedgerKey {
  if (!/^[A-Za-z0-9_-]+$/u.test(cursor)) throw new LedgerCursorError('encoding');
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw new LedgerCursorError('encoding');
  }
  const parsed = LedgerCursor.safeParse(raw);
  if (!parsed.success) throw new LedgerCursorError('schema');
  return { startedAt: parsed.data.started_at, runId: parsed.data.run_id };
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** The `list` item for one history row. */
function historyItem(entry: HistoryEntry): ListRunItem {
  return {
    kind: 'run',
    runId: entry.runId,
    workflowName: entry.intentText,
    status: entry.status,
    startedAt: entry.startedAt,
    durationMs: entry.durationMs,
    ...(entry.taskOutcome === null ? {} : { taskOutcome: entry.taskOutcome }),
    taskType: entry.taskType,
    costUsd: entry.costUsd,
    hasDocument: entry.briefId !== null,
    outcomeReason: entry.outcomeReason ?? null,
  };
}

/** The `list` item for an unfinished run's workflow-shaped manifest, or null. */
function manifestItem(manifest: Readonly<Record<string, unknown>>): ListRunItem | null {
  const runId = asString(manifest.runId);
  const workflowName = asString(manifest.workflowName);
  const startedAt = asString(manifest.startedAt);
  if (runId === null || workflowName === null || startedAt === null) return null;
  const outcome = asString(manifest.taskOutcome);
  return {
    kind: 'run',
    runId,
    workflowName,
    status: asString(manifest.status) ?? 'unknown',
    startedAt,
    durationMs: null,
    ...(outcome !== null && TASK_OUTCOMES.has(outcome)
      ? { taskOutcome: outcome as TaskOutcome }
      : {}),
    taskType:
      manifest.runKind === 'agentic' && LEDGER_MODES.has(workflowName)
        ? (workflowName as LedgerMode)
        : 'run',
  };
}

async function readManifest(
  fs: LedgerFs,
  dir: string,
): Promise<Readonly<Record<string, unknown>> | null> {
  try {
    const raw = JSON.parse(await fs.readFile(join(dir, 'manifest.json'))) as unknown;
    return raw !== null && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : null;
  } catch {
    // Not written yet (a run that is just starting), or unreadable.
    return null;
  }
}

/** True when an active run passes the Ledger filters. */
function matchesFilters(item: ListRunItem, query: LedgerQuery): boolean {
  if (query.mode !== undefined && query.mode.length > 0) {
    if (item.taskType === undefined || !query.mode.includes(item.taskType)) return false;
  }
  // An active run has no outcome yet: an outcome filter leaves it out.
  if (query.outcome !== undefined && query.outcome.length > 0) return false;
  if (query.since !== undefined && item.startedAt < query.since) return false;
  if (query.until !== undefined && item.startedAt >= query.until) return false;
  if (query.text !== undefined) {
    const needle = query.text.toLowerCase();
    if (
      !item.workflowName.toLowerCase().includes(needle) &&
      !item.runId.toLowerCase().includes(needle)
    ) {
      return false;
    }
  }
  if (query.workflow !== undefined && item.workflowName !== query.workflow) return false;
  if (query.status !== undefined && item.status !== query.status) return false;
  return true;
}

async function activeRegion(query: LedgerQuery, deps: RunLedgerDeps): Promise<LedgerActiveRun[]> {
  if (deps.activeRuns === undefined) return [];
  const fs = deps.fs ?? NODE_LEDGER_FS;
  const known = await deps.activeRuns().catch(() => [] as readonly ActiveRun[]);
  const active: LedgerActiveRun[] = [];
  for (const run of known) {
    // Only a well-formed run id ever becomes a path.
    if (!isRunId(run.runId)) continue;
    const manifest = await readManifest(fs, join(deps.runsDir, run.runId));
    if (manifest !== null && !NON_TERMINAL.has(asString(manifest.status) ?? 'running')) {
      // It has ended: the index row is its place in the Ledger.
      continue;
    }
    const item: ListRunItem | null =
      (manifest === null ? null : manifestItem(manifest)) ??
      (run.workflowName !== undefined && run.startedAt !== undefined
        ? {
            kind: 'run',
            runId: run.runId,
            workflowName: run.workflowName,
            status: 'running',
            startedAt: run.startedAt,
            durationMs: null,
          }
        : null);
    if (item !== null) active.push({ ...item, displayedState: run.displayedState });
  }
  return active
    .filter((run) => matchesFilters(run, query))
    .sort((a, b) => compareNewestFirst(a, b));
}

/**
 * One Ledger page; see the module comment.
 *
 * @param query - `limit` is taken as given; callers clamp it.
 * @throws {LedgerUnavailableError} when the history index cannot be read.
 */
export async function queryRunLedger(
  query: LedgerQuery,
  deps: RunLedgerDeps,
): Promise<LedgerResult> {
  if (deps.reconcile !== undefined) await deps.reconcile().catch(() => undefined);
  const store = deps.historyStore;
  if (store === null) throw new LedgerUnavailableError();
  const page = await store.page({
    limit: query.limit,
    ...(query.before === undefined ? {} : { before: query.before }),
    ...(query.outcome === undefined ? {} : { outcome: query.outcome }),
    ...(query.mode === undefined ? {} : { mode: query.mode }),
    ...(query.since === undefined ? {} : { since: query.since }),
    ...(query.until === undefined ? {} : { until: query.until }),
    ...(query.text === undefined ? {} : { text: query.text }),
    ...(query.workflow === undefined ? {} : { workflow: query.workflow }),
    ...(query.status === undefined ? {} : { status: query.status }),
  });
  if (!page.isOk) throw new LedgerUnavailableError(page.error.message);

  const items = page.value.entries.map(historyItem);
  const last = items.at(-1);
  const next =
    page.value.hasMore && last !== undefined
      ? { startedAt: last.startedAt, runId: last.runId }
      : null;
  const active = query.before === undefined ? await activeRegion(query, deps) : [];
  return { items, next, active };
}
