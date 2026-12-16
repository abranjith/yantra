/**
 * `HistoryStore` — the indexed record of every task Yantra runs.
 *
 * Backs instant `yantra list` and `yantra usage`, and is the raw material a
 * future personalization signal is *derived* from — but **`history` rows never
 * leave this table for an LLM** (feature spec §2; enforced structurally by
 * TASK-004's input typing and TASK-005's import-graph guard).
 *
 * The table is a cache: {@link SqliteHistoryStore.rebuildFromRuns} reconstructs
 * it entirely from each `runs/<id>/manifest.json` (+ brief metadata), so a deleted or
 * corrupt `index.db` is a recoverable warning, never data loss (plan §7).
 */

import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import {
  TaskOutcome,
  describeOutcome,
  err,
  isShortfallNotice,
  ok,
  type BriefNotice,
  type Result,
} from '@yantra/protocol';

import { runsRoot } from '../browser/paths.js';
import type { Logger } from '../browser/types.js';
import {
  readTerminalFacts,
  type TerminalFacts,
  type TerminalManifestFields,
} from '../run-view/terminal-reason.js';

import type { DatabaseSync } from './sqlite.js';
import { IndexDbError, type HistoryStatus, type TaskType } from './types.js';

/** One recorded task, as stored in and read from the `history` table. */
export interface HistoryEntry {
  /** Join key to the run directory (`runs/<run_id>/`). Unique. */
  readonly runId: string;
  /** The task verb. */
  readonly taskType: TaskType;
  /** The query/goal/workflow name as typed. Never sent to an LLM. */
  readonly intentText: string;
  /** Linked `brief.json` id, or null (workflow runs, or brief unavailable). */
  readonly briefId: string | null;
  /** Terminal outcome. */
  readonly status: HistoryStatus;
  /** ISO-8601 start timestamp. */
  readonly startedAt: string;
  /** ISO-8601 finish timestamp, or null when unfinished/unknown. */
  readonly finishedAt: string | null;
  /** Wall-clock duration in ms, or null. */
  readonly durationMs: number | null;
  /** Task cost in USD, or null when not metered. */
  readonly costUsd: number | null;
  /** Search or LLM provider label for usage rollups, or null. */
  readonly provider: string | null;
  /** The task-outcome word: the run's one status. Null only on rows written before v6. */
  readonly taskOutcome: TaskOutcome | null;
  /** Why the run ended as it did ({@link describeOutcome}); null when it is simply done. */
  readonly outcomeReason?: string | null;
}

/** Filter for {@link HistoryStore.list}. */
export interface HistoryListFilter {
  /** Restrict to a single task type. */
  readonly taskType?: TaskType;
  /** Only rows with `started_at >= since` (ISO-8601). */
  readonly since?: string;
  /** Max rows (default 50, most-recent first). */
  readonly limit?: number;
  /**
   * Keyset cursor: only rows strictly after this one in
   * `started_at DESC, run_id DESC` order (FEAT-065 TASK-007). Rows inserted
   * newer than the cursor never shift later pages.
   */
  readonly before?: { readonly startedAt: string; readonly runId: string };
}

/** A Ledger outcome filter: every indexed run has an outcome. */
export type HistoryOutcomeFilter = TaskOutcome;

/** One keyset page request for {@link HistoryStore.page} (FEAT-066). */
export interface HistoryPageQuery {
  /** Rows wanted; the store fetches one more to know whether a next page exists. */
  readonly limit: number;
  /** Only rows strictly after this one in `started_at DESC, run_id DESC` order. */
  readonly before?: { readonly startedAt: string; readonly runId: string };
  /** `task_outcome IN (…)`; `unknown` matches `task_outcome IS NULL`. */
  readonly outcome?: readonly HistoryOutcomeFilter[];
  /** `task_type IN (…)`. */
  readonly mode?: readonly TaskType[];
  /** `started_at >= since`. */
  readonly since?: string;
  /** `started_at < until`. */
  readonly until?: string;
  /** Case-insensitive literal substring of `intent_text` or `run_id`. */
  readonly text?: string;
  /** `intent_text = workflow` (the `list --workflow` semantics on index rows). */
  readonly workflow?: string;
  /** `status = status` (the `list --status` semantics on index rows). */
  readonly status?: string;
}

/** One page of history rows. */
export interface HistoryPage {
  readonly entries: readonly HistoryEntry[];
  /** True when at least one more row follows the last entry. */
  readonly hasMore: boolean;
}

/** Escapes `%`, `_` and `\` so user text matches literally under `LIKE … ESCAPE '\'`. */
export function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/** Filter for {@link HistoryStore.usageRollup}. */
export interface UsageRollupFilter {
  /** Only rows with `started_at >= since` (ISO-8601). */
  readonly since?: string;
  /** Restrict to a single task type. */
  readonly taskType?: TaskType;
}

/** One (day, provider) usage bucket. */
export interface UsageRollupRow {
  /** UTC calendar day (`YYYY-MM-DD`) derived from `started_at`. */
  readonly day: string;
  /** Provider label, or null for tasks without one. */
  readonly provider: string | null;
  /** Number of tasks in this bucket. */
  readonly taskCount: number;
  /** Summed `cost_usd` across the bucket (0 when none metered). */
  readonly totalCostUsd: number;
}

/**
 * Repository interface over the `history` table. Fallible operations return
 * `Result` — the caller (CLI) degrades to a file scan rather than failing a
 * task when the index is unavailable.
 */
export interface HistoryStore {
  /** Inserts (or upserts on duplicate `run_id`) one task record. */
  record(entry: HistoryEntry): Promise<Result<void, IndexDbError>>;
  /**
   * Reads `runs/<runId>/manifest.json` (+ brief.json) and records the derived
   * entry — the "record on task completion" path shared by `ask`/`run`. Reading
   * from the canonical run dir keeps the index a faithful cache of the files.
   * Resolves to `ok(false)` when the manifest is missing/unrecognized.
   */
  recordFromRunDir(runId: string): Promise<Result<boolean, IndexDbError>>;
  /** Lists tasks most-recent first, optionally filtered by type/since. */
  list(filter?: HistoryListFilter): Promise<Result<readonly HistoryEntry[], IndexDbError>>;
  /**
   * One keyset page with the Ledger filters (FEAT-066), always parameterized.
   * Ties on `started_at` never skip or repeat a row.
   */
  page(query: HistoryPageQuery): Promise<Result<HistoryPage, IndexDbError>>;
  /** Which of `runIds` have a history row, regardless of any filter. */
  knownRunIds(runIds: readonly string[]): Promise<Result<ReadonlySet<string>, IndexDbError>>;
  /**
   * A value that changes whenever another connection commits to the index
   * (`PRAGMA data_version`), so a long-lived reader can poll for change
   * cheaply (FEAT-065 TASK-008).
   */
  changeToken(): Result<number, IndexDbError>;
  /** Rolls up task count + cost grouped by (day, provider). */
  usageRollup(filter?: UsageRollupFilter): Promise<Result<readonly UsageRollupRow[], IndexDbError>>;
  /** Reconstructs the whole table from the run tree. Returns rows written. */
  rebuildFromRuns(): Promise<Result<{ rowCount: number }, IndexDbError>>;
}

/** Constructor dependencies for {@link SqliteHistoryStore}. */
export interface SqliteHistoryStoreDeps {
  /** Open, migrated index handle. */
  readonly db: DatabaseSync;
  /** Runs directory to scan on rebuild; defaults to {@link runsRoot}. */
  readonly runsDir?: string;
  /** Optional logger — writes at debug, rebuild counts at info. */
  readonly logger?: Logger;
}

const DEFAULT_LIST_LIMIT = 50;

const UPSERT_SQL = `
  INSERT INTO history
    (run_id, task_type, intent_text, brief_id, status,
     started_at, finished_at, duration_ms, cost_usd, provider, task_outcome, outcome_reason)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(run_id) DO UPDATE SET
    task_type   = excluded.task_type,
    intent_text = excluded.intent_text,
    brief_id    = excluded.brief_id,
    status      = excluded.status,
    started_at  = excluded.started_at,
    finished_at = excluded.finished_at,
    duration_ms = excluded.duration_ms,
    cost_usd    = excluded.cost_usd,
    provider    = excluded.provider,
    task_outcome = excluded.task_outcome,
    outcome_reason = excluded.outcome_reason
`;

const SELECT_COLUMNS = `run_id, task_type, intent_text, brief_id, status, started_at,
                  finished_at, duration_ms, cost_usd, provider, task_outcome, outcome_reason`;

/** SQLite-backed {@link HistoryStore}. */
export class SqliteHistoryStore implements HistoryStore {
  private readonly db: DatabaseSync;
  private readonly runsDir: string;
  private readonly logger: Logger | null;

  public constructor(deps: SqliteHistoryStoreDeps) {
    this.db = deps.db;
    this.runsDir = deps.runsDir ?? runsRoot();
    this.logger = deps.logger ?? null;
  }

  public record(entry: HistoryEntry): Promise<Result<void, IndexDbError>> {
    try {
      this.insert(entry);
      this.logger?.debug?.({ runId: entry.runId, taskType: entry.taskType }, 'history recorded');
      return Promise.resolve(ok(undefined));
    } catch (error) {
      return Promise.resolve(
        err(
          new IndexDbError('failed to record history entry', {
            op: 'history.record',
            cause: error,
          }),
        ),
      );
    }
  }

  public async recordFromRunDir(runId: string): Promise<Result<boolean, IndexDbError>> {
    let entry: HistoryEntry | null;
    try {
      entry = await this.readRunManifest(runId);
    } catch (error) {
      return err(
        new IndexDbError('failed to read run manifest for recording', {
          op: 'history.recordFromRunDir',
          cause: error,
        }),
      );
    }
    if (entry === null) {
      return ok(false);
    }
    const recorded = await this.record(entry);
    return recorded.isOk ? ok(true) : recorded;
  }

  public list(
    filter: HistoryListFilter = {},
  ): Promise<Result<readonly HistoryEntry[], IndexDbError>> {
    try {
      const clauses: string[] = [];
      const params: (string | number)[] = [];
      if (filter.taskType !== undefined) {
        clauses.push('task_type = ?');
        params.push(filter.taskType);
      }
      if (filter.since !== undefined) {
        clauses.push('started_at >= ?');
        params.push(filter.since);
      }
      if (filter.before !== undefined) {
        clauses.push('(started_at < ? OR (started_at = ? AND run_id < ?))');
        params.push(filter.before.startedAt, filter.before.startedAt, filter.before.runId);
      }
      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const limit = filter.limit ?? DEFAULT_LIST_LIMIT;

      const rows = this.db
        .prepare(
          `SELECT ${SELECT_COLUMNS}
             FROM history
             ${where}
             ORDER BY started_at DESC, run_id DESC
             LIMIT ?`,
        )
        .all(...params, limit) as unknown as HistoryRow[];

      return Promise.resolve(ok(rows.map(rowToEntry)));
    } catch (error) {
      return Promise.resolve(
        err(new IndexDbError('failed to list history', { op: 'history.list', cause: error })),
      );
    }
  }

  public page(query: HistoryPageQuery): Promise<Result<HistoryPage, IndexDbError>> {
    try {
      const clauses: string[] = [];
      const params: (string | number)[] = [];
      if (query.before !== undefined) {
        clauses.push('(started_at < ? OR (started_at = ? AND run_id < ?))');
        params.push(query.before.startedAt, query.before.startedAt, query.before.runId);
      }
      if (query.outcome !== undefined && query.outcome.length > 0) {
        clauses.push(`task_outcome IN (${query.outcome.map(() => '?').join(', ')})`);
        params.push(...query.outcome);
      }
      if (query.mode !== undefined && query.mode.length > 0) {
        clauses.push(`task_type IN (${query.mode.map(() => '?').join(', ')})`);
        params.push(...query.mode);
      }
      if (query.since !== undefined) {
        clauses.push('started_at >= ?');
        params.push(query.since);
      }
      if (query.until !== undefined) {
        clauses.push('started_at < ?');
        params.push(query.until);
      }
      if (query.text !== undefined) {
        // SQLite's LIKE is case-insensitive for ASCII; user wildcards are escaped.
        const pattern = `%${escapeLikePattern(query.text)}%`;
        clauses.push("(intent_text LIKE ? ESCAPE '\\' OR run_id LIKE ? ESCAPE '\\')");
        params.push(pattern, pattern);
      }
      if (query.workflow !== undefined) {
        clauses.push('intent_text = ?');
        params.push(query.workflow);
      }
      if (query.status !== undefined) {
        clauses.push('status = ?');
        params.push(query.status);
      }
      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const rows = this.db
        .prepare(
          `SELECT ${SELECT_COLUMNS}
             FROM history
             ${where}
             ORDER BY started_at DESC, run_id DESC
             LIMIT ?`,
        )
        .all(...params, query.limit + 1) as unknown as HistoryRow[];
      const entries = rows.slice(0, query.limit).map(rowToEntry);
      return Promise.resolve(ok({ entries, hasMore: rows.length > query.limit }));
    } catch (error) {
      return Promise.resolve(
        err(new IndexDbError('failed to page history', { op: 'history.page', cause: error })),
      );
    }
  }

  public knownRunIds(
    runIds: readonly string[],
  ): Promise<Result<ReadonlySet<string>, IndexDbError>> {
    try {
      const known = new Set<string>();
      // Bounded batches keep each statement well under SQLite's variable limit.
      for (let start = 0; start < runIds.length; start += 500) {
        const batch = runIds.slice(start, start + 500);
        const rows = this.db
          .prepare(
            `SELECT run_id FROM history WHERE run_id IN (${batch.map(() => '?').join(', ')})`,
          )
          .all(...batch) as unknown as { run_id: string }[];
        for (const row of rows) known.add(row.run_id);
      }
      return Promise.resolve(ok(known));
    } catch (error) {
      return Promise.resolve(
        err(
          new IndexDbError('failed to look up history rows', {
            op: 'history.knownRunIds',
            cause: error,
          }),
        ),
      );
    }
  }

  public changeToken(): Result<number, IndexDbError> {
    try {
      const row = this.db.prepare('PRAGMA data_version').get() as { data_version: number };
      return ok(row.data_version);
    } catch (error) {
      return err(
        new IndexDbError('failed to read the index change token', {
          op: 'history.changeToken',
          cause: error,
        }),
      );
    }
  }

  public usageRollup(
    filter: UsageRollupFilter = {},
  ): Promise<Result<readonly UsageRollupRow[], IndexDbError>> {
    try {
      const clauses: string[] = [];
      const params: string[] = [];
      if (filter.taskType !== undefined) {
        clauses.push('task_type = ?');
        params.push(filter.taskType);
      }
      if (filter.since !== undefined) {
        clauses.push('started_at >= ?');
        params.push(filter.since);
      }
      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

      const rows = this.db
        .prepare(
          `SELECT substr(started_at, 1, 10) AS day,
                  provider                   AS provider,
                  COUNT(*)                   AS task_count,
                  COALESCE(SUM(cost_usd), 0) AS total_cost_usd
             FROM history
             ${where}
             GROUP BY day, provider
             ORDER BY day DESC, provider ASC`,
        )
        .all(...params) as unknown as UsageRow[];

      return Promise.resolve(
        ok(
          rows.map((row) => ({
            day: row.day,
            provider: row.provider ?? null,
            taskCount: Number(row.task_count),
            totalCostUsd: Number(row.total_cost_usd),
          })),
        ),
      );
    } catch (error) {
      return Promise.resolve(
        err(
          new IndexDbError('failed to roll up usage', { op: 'history.usageRollup', cause: error }),
        ),
      );
    }
  }

  public async rebuildFromRuns(): Promise<Result<{ rowCount: number }, IndexDbError>> {
    let entries: readonly HistoryEntry[];
    try {
      entries = await this.scanRuns();
    } catch (error) {
      return err(
        new IndexDbError('failed to scan run tree for rebuild', {
          op: 'history.rebuildFromRuns',
          cause: error,
        }),
      );
    }

    try {
      this.db.exec('BEGIN');
      this.db.exec('DELETE FROM history');
      for (const entry of entries) {
        this.insert(entry);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // ignore rollback failure
      }
      return err(
        new IndexDbError('failed to write rebuilt history', {
          op: 'history.rebuildFromRuns',
          cause: error,
        }),
      );
    }

    this.logger?.info?.({ rowCount: entries.length }, 'history index rebuilt from run tree');
    return ok({ rowCount: entries.length });
  }

  /** Prepares + runs the upsert for one entry. */
  private insert(entry: HistoryEntry): void {
    this.db
      .prepare(UPSERT_SQL)
      .run(
        entry.runId,
        entry.taskType,
        entry.intentText,
        entry.briefId,
        entry.status,
        entry.startedAt,
        entry.finishedAt,
        entry.durationMs,
        entry.costUsd,
        entry.provider,
        entry.taskOutcome ?? null,
        entry.outcomeReason ?? null,
      );
  }

  /** Reads every run dir's manifest.json into normalized history entries. */
  private async scanRuns(): Promise<readonly HistoryEntry[]> {
    let dirents: string[];
    try {
      dirents = await readdir(this.runsDir);
    } catch {
      // Absent runs dir → nothing to rebuild.
      return [];
    }

    const results = await Promise.all(
      dirents.map((dir) => this.readRunManifest(dir).catch(() => null)),
    );
    return results.filter((entry): entry is HistoryEntry => entry !== null);
  }

  /** Parses one run dir's manifest (+ brief.json) into a HistoryEntry, or null. */
  private readRunManifest(dir: string): Promise<HistoryEntry | null> {
    return readRunEntry(this.runsDir, dir);
  }
}

/**
 * The history entry for one run directory, exactly as the index records it
 * (its outcome and reason included), or null when the run has not ended or
 * its manifest is missing or unrecognized. The run page reads its outcome
 * here too, so it and the Ledger never disagree.
 */
export async function readRunEntry(runsDir: string, dir: string): Promise<HistoryEntry | null> {
  const runDir = join(runsDir, dir);
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(join(runDir, 'manifest.json'), 'utf8'));
  } catch {
    return null;
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const manifest = raw as Record<string, unknown>;
  const briefMeta = await readBriefMeta(runDir);
  const terminal = await readTerminalFacts(runDir, terminalManifestFields(manifest)).catch(
    () => null,
  );
  return deriveHistoryEntry(dir, manifest, { ...briefMeta, terminal });
}

/** Best-effort read of `brief.json` or templated `document.json` metadata. */
async function readBriefMeta(runDir: string): Promise<BriefMeta> {
  for (const filename of ['brief.json', 'document.json']) {
    try {
      const document = JSON.parse(await readFile(join(runDir, filename), 'utf8')) as {
        brief_id?: unknown;
        report_id?: unknown;
        title?: unknown;
        notices?: unknown;
        metadata?: { usage?: { cost_usd?: unknown } | null };
      };
      const id = document.brief_id ?? document.report_id;
      const briefId = typeof id === 'string' ? id : null;
      const costUsd =
        typeof document.metadata?.usage?.cost_usd === 'number'
          ? document.metadata.usage.cost_usd
          : null;
      return {
        briefId,
        costUsd,
        title: typeof document.title === 'string' ? document.title : null,
        ...(Array.isArray(document.notices)
          ? { shortfalls: shortfallReasons(document.notices as unknown[]) }
          : {}),
      };
    } catch {
      // Try the other supported artifact family.
    }
  }
  return { briefId: null, costUsd: null };
}

/** The reasons of a document's shortfall notices ({@link isShortfallNotice}), in order. */
function shortfallReasons(notices: readonly unknown[]): string[] {
  const reasons: string[] = [];
  for (const notice of notices) {
    if (notice === null || typeof notice !== 'object') continue;
    const { kind, reason } = notice as { kind?: unknown; reason?: unknown };
    if (typeof kind !== 'string' || typeof reason !== 'string') continue;
    if (isShortfallNotice({ kind: kind as BriefNotice['kind'] })) reasons.push(reason);
  }
  return reasons;
}

/** The manifest fields the terminal-facts reader takes, from either manifest shape. */
function terminalManifestFields(raw: Readonly<Record<string, unknown>>): TerminalManifestFields {
  const agentError = raw.agentError as { code?: unknown; message?: unknown } | undefined;
  const failureClass = asString(raw.failureClass) ?? asString(raw.failure_class);
  const pipelineMessage = asString(raw.failure_reason);
  return {
    terminationReason: asString(raw.terminationReason),
    failureClass,
    agentError:
      agentError !== undefined &&
      typeof agentError.code === 'string' &&
      typeof agentError.message === 'string'
        ? { code: agentError.code, message: agentError.message }
        : pipelineMessage === null
          ? null
          : { code: failureClass ?? 'unexpected', message: pipelineMessage },
  };
}

/** What a run directory holds beyond its manifest, for {@link deriveHistoryEntry}. */
export interface RunFacts {
  readonly briefId: string | null;
  readonly costUsd: number | null;
  readonly title?: string | null;
  /** Shortfall notice reasons from the saved Brief; absent when no document was read. */
  readonly shortfalls?: readonly string[];
  /** How the run ended, merged across its records. */
  readonly terminal?: TerminalFacts | null;
}

type BriefMeta = RunFacts;

/** Raw `history` row shape as returned by node:sqlite. */
interface HistoryRow {
  readonly run_id: string;
  readonly task_type: TaskType;
  readonly intent_text: string;
  readonly brief_id: string | null;
  readonly status: HistoryStatus;
  readonly started_at: string;
  readonly finished_at: string | null;
  readonly duration_ms: number | null;
  readonly cost_usd: number | null;
  readonly provider: string | null;
  readonly task_outcome: TaskOutcome | null;
  readonly outcome_reason: string | null;
}

interface UsageRow {
  readonly day: string;
  readonly provider: string | null;
  readonly task_count: number;
  readonly total_cost_usd: number;
}

function rowToEntry(row: HistoryRow): HistoryEntry {
  return {
    runId: row.run_id,
    taskType: row.task_type,
    intentText: row.intent_text,
    briefId: row.brief_id,
    status: row.status,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    durationMs: row.duration_ms === null ? null : Number(row.duration_ms),
    costUsd: row.cost_usd === null ? null : Number(row.cost_usd),
    provider: row.provider,
    taskOutcome: row.task_outcome ?? null,
    outcomeReason: row.outcome_reason ?? null,
  };
}

const ASK_TASK_TYPES = new Set<TaskType>(['ask', 'research', 'do']);

/**
 * Normalizes a run manifest (the workflow `RunManifest` shape, or the
 * snake_case ask/research pipeline shape) into a {@link HistoryEntry}. Returns
 * null for non-terminal or unrecognized manifests so the index only stores
 * finished runs.
 *
 * Every row gets an outcome, its one status: the outcome the run recorded, else
 * the one its manifest status implies. A saved ask/research Brief is `partial`
 * only when it carries a shortfall notice ({@link isShortfallNotice}). The
 * row's `status` follows the outcome, and `outcomeReason` says why it is not
 * simply done ({@link describeOutcome}).
 */
export function deriveHistoryEntry(
  dirName: string,
  raw: Readonly<Record<string, unknown>>,
  facts: RunFacts | null,
): HistoryEntry | null {
  const workflowName = asString(raw.workflowName);
  if (workflowName !== null) return workflowEntry(dirName, raw, workflowName, facts);

  // --- Ask/research/do pipeline manifest: has `type` + `query` (ask) or `topic` (research).
  const type = raw.type;
  if (typeof type !== 'string' || !ASK_TASK_TYPES.has(type as TaskType)) return null;
  const startedAt = asString(raw.started_at);
  if (startedAt === null) return null;
  const finishedAt = asString(raw.finished_at);
  const recorded = taskOutcomeOf(raw.taskOutcome) ?? pipelineOutcome(asString(raw.status));
  const outcome = briefOutcome(recorded, raw, facts);
  return {
    runId: dirName,
    taskType: type as TaskType,
    intentText: asString(raw.query) ?? asString(raw.topic) ?? '',
    briefId: facts?.briefId ?? null,
    status: OUTCOME_STATUS[outcome],
    startedAt,
    finishedAt,
    durationMs: durationBetween(startedAt, finishedAt),
    costUsd: facts?.costUsd ?? null,
    provider: asString(raw.search_provider),
    taskOutcome: outcome,
    outcomeReason: reasonFor(outcome, raw, facts),
  };
}

/** A workflow-shaped manifest (`run`, and agentic `ask`/`research`/`do`). */
function workflowEntry(
  dirName: string,
  raw: Readonly<Record<string, unknown>>,
  workflowName: string,
  facts: RunFacts | null,
): HistoryEntry | null {
  const startedAt = asString(raw.startedAt);
  if (startedAt === null) return null;
  const status = asString(raw.status);
  // running/queued → not finished, so not history.
  if (status === 'running' || status === 'queued') return null;
  const recorded = taskOutcomeOf(raw.taskOutcome) ?? workflowOutcome(status);
  if (recorded === null) return null;
  const finishedAt = asString(raw.endedAt);
  const agenticTaskType =
    raw.runKind === 'agentic' && ASK_TASK_TYPES.has(workflowName as TaskType)
      ? (workflowName as TaskType)
      : null;
  return {
    runId: asString(raw.runId) ?? dirName,
    taskType: agenticTaskType ?? 'run',
    intentText: agenticTaskType === null ? workflowName : (facts?.title ?? workflowName),
    briefId: facts?.briefId ?? null,
    status: OUTCOME_STATUS[recorded],
    startedAt,
    finishedAt,
    durationMs: asNumber(raw.durationMs) ?? durationBetween(startedAt, finishedAt),
    costUsd: facts?.costUsd ?? null,
    provider:
      agenticTaskType === null
        ? null
        : asString(
            typeof raw.agent === 'object' && raw.agent !== null
              ? (raw.agent as Record<string, unknown>).provider
              : null,
          ),
    taskOutcome: recorded,
    outcomeReason: reasonFor(recorded, raw, facts),
  };
}

/**
 * A saved ask/research Brief is `partial` exactly when it carries a shortfall
 * notice, whatever word an older run recorded. An interrupted run, or one that
 * failed, handed off or was stopped, keeps its recorded outcome.
 */
function briefOutcome(
  recorded: TaskOutcome,
  raw: Readonly<Record<string, unknown>>,
  facts: RunFacts | null,
): TaskOutcome {
  if (recorded !== 'fulfilled' && recorded !== 'partial') return recorded;
  if (raw.executionState === 'interrupted' || facts?.shortfalls === undefined) return recorded;
  return facts.shortfalls.length > 0 ? 'partial' : 'fulfilled';
}

function reasonFor(
  outcome: TaskOutcome,
  raw: Readonly<Record<string, unknown>>,
  facts: RunFacts | null,
): string | null {
  const terminal = facts?.terminal ?? null;
  return describeOutcome({
    outcome,
    interrupted: raw.executionState === 'interrupted',
    terminationReason: terminal?.terminationReason ?? asString(raw.terminationReason),
    failureClass: terminal?.failureClass ?? null,
    message: terminal?.message ?? null,
    blocker: terminal?.blocker ?? null,
    shortfalls: facts?.shortfalls ?? [],
  });
}

const TASK_OUTCOMES: ReadonlySet<string> = new Set(TaskOutcome.options);

/** The history `status` each outcome implies, so the two never disagree. */
const OUTCOME_STATUS: Readonly<Record<TaskOutcome, HistoryStatus>> = {
  fulfilled: 'succeeded',
  partial: 'succeeded',
  handoff: 'handoff',
  failed: 'failed',
  aborted: 'aborted',
};

/** A manifest's `taskOutcome`, or null when absent or not a known word. */
function taskOutcomeOf(value: unknown): TaskOutcome | null {
  return typeof value === 'string' && TASK_OUTCOMES.has(value) ? (value as TaskOutcome) : null;
}

/** The outcome an ask-pipeline status (`ok`/`partial`/`failed`) implies. */
function pipelineOutcome(status: string | null): TaskOutcome {
  if (status === 'failed') return 'failed';
  return status === 'partial' ? 'partial' : 'fulfilled';
}

/** The outcome a workflow run status implies, or null while the run has not ended. */
function workflowOutcome(status: string | null): TaskOutcome | null {
  switch (status) {
    case 'completed':
      return 'fulfilled';
    case 'failed':
      return 'failed';
    case 'aborted':
      return 'aborted';
    case 'paused':
      return 'handoff';
    default:
      return null;
  }
}

function durationBetween(startedAt: string, finishedAt: string | null): number | null {
  if (finishedAt === null) {
    return null;
  }
  const ms = new Date(finishedAt).getTime() - new Date(startedAt).getTime();
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
