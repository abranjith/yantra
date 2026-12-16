// @no-llm
/**
 * The Ledger query (FEAT-066 TASK-002): finished runs from the history index
 * only (keyset paging, filters, items with their outcome and reason), runs in
 * progress from what the caller reports, LedgerUnavailableError when the index
 * cannot be read, and versioned cursors.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { err } from '@yantra/protocol';
import {
  buildRunDir,
  fixtureInstant,
  fixtureRunId,
  workflowManifest,
} from '@yantra/test-helpers/run-dirs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SqliteHistoryStore, type HistoryEntry } from '../../src/index-db/history-store.js';
import { runMigrations } from '../../src/index-db/migrations.js';
import { DatabaseSync } from '../../src/index-db/sqlite.js';
import { IndexDbError } from '../../src/index-db/types.js';
import { LedgerCursorError, LedgerUnavailableError } from '../../src/run-view/errors.js';
import {
  NODE_LEDGER_FS,
  compareNewestFirst,
  decodeLedgerCursor,
  encodeLedgerCursor,
  queryRunLedger,
  type LedgerFs,
  type LedgerQuery,
  type LedgerResult,
  type RunLedgerDeps,
} from '../../src/run-view/ledger.js';

let runsDir: string;
let db: DatabaseSync;
let store: SqliteHistoryStore;

beforeEach(async () => {
  runsDir = await mkdtemp(join(tmpdir(), 'yantra-ledger-'));
  db = new DatabaseSync(':memory:');
  runMigrations(db);
  store = new SqliteHistoryStore({ db, runsDir });
});

afterEach(async () => {
  db.close();
  await rm(runsDir, { recursive: true, force: true });
});

function historyEntry(seconds: number, overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    runId: fixtureRunId(seconds),
    taskType: 'run',
    intentText: 'fixture',
    briefId: null,
    status: 'succeeded',
    startedAt: fixtureInstant(seconds),
    finishedAt: fixtureInstant(seconds),
    durationMs: 1000,
    costUsd: null,
    provider: null,
    taskOutcome: 'fulfilled',
    outcomeReason: null,
    ...overrides,
  };
}

async function fileRun(seconds: number, overrides: Record<string, unknown> = {}): Promise<string> {
  const runId = fixtureRunId(seconds);
  await buildRunDir(runsDir, {
    runId,
    manifest: workflowManifest(runId, { startedAt: fixtureInstant(seconds), ...overrides }),
  });
  return runId;
}

function query(overrides: Partial<LedgerQuery> = {}): LedgerQuery {
  return { limit: 50, ...overrides };
}

function deps(overrides: Partial<RunLedgerDeps> = {}): RunLedgerDeps {
  return { historyStore: store, runsDir, ...overrides };
}

/** A LedgerFs that counts reads and delegates to Node. */
function countingFs(): LedgerFs & { reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    readFile: (path) => {
      reads.push(path);
      return NODE_LEDGER_FS.readFile(path);
    },
  };
}

async function walk(q: LedgerQuery, d: RunLedgerDeps): Promise<{ ids: string[]; pages: number }> {
  const ids: string[] = [];
  let pages = 0;
  let before: LedgerQuery['before'];
  for (;;) {
    const page: LedgerResult = await queryRunLedger(
      { ...q, ...(before === undefined ? {} : { before }) },
      d,
    );
    pages += 1;
    ids.push(...page.items.map((item) => item.runId));
    if (page.next === null) break;
    before = page.next;
  }
  return { ids, pages };
}

describe('the history index is the only source', () => {
  it('pages index rows by keyset with no gap or duplicate', async () => {
    for (let i = 0; i < 120; i++)
      await store.record(
        historyEntry(Math.floor(i / 3), { runId: `r-${String(i).padStart(3, '0')}` }),
      );

    const { ids, pages } = await walk(query({ limit: 50 }), deps());

    expect(pages).toBe(3);
    expect(ids).toHaveLength(120);
    expect(new Set(ids).size).toBe(120);
  });

  it('ends on an exact last page with no extra empty page', async () => {
    for (let i = 0; i < 4; i++) await store.record(historyEntry(i));

    const { ids, pages } = await walk(query({ limit: 2 }), deps());

    expect(pages).toBe(2);
    expect(ids).toEqual([3, 2, 1, 0].map((seconds) => fixtureRunId(seconds)));
  });

  it('never lists or reads a run folder the index does not know', async () => {
    // Arrange: one indexed run and one finished run that only exists on disk.
    await store.record(historyEntry(1));
    await fileRun(2, { status: 'completed', taskOutcome: 'fulfilled' });
    const fs = countingFs();

    // Act
    const page = await queryRunLedger(query(), deps({ fs }));

    // Assert
    expect(page.items.map((item) => item.runId)).toEqual([fixtureRunId(1)]);
    expect(fs.reads).toEqual([]);
  });

  it('returns an empty page when the index has no runs', async () => {
    const page = await queryRunLedger(query(), deps({ runsDir: join(runsDir, 'missing') }));
    expect(page).toEqual({ items: [], next: null, active: [] });
  });

  it('fails with LedgerUnavailableError when the index could not be opened', async () => {
    await fileRun(1);
    await expect(queryRunLedger(query(), deps({ historyStore: null }))).rejects.toBeInstanceOf(
      LedgerUnavailableError,
    );
  });

  it('fails with LedgerUnavailableError when the index read fails, never falling back', async () => {
    await fileRun(1);
    const failing: SqliteHistoryStore = Object.assign(Object.create(store) as SqliteHistoryStore, {
      page: () =>
        Promise.resolve(err(new IndexDbError('locked', { op: 'history.page' }))) as ReturnType<
          SqliteHistoryStore['page']
        >,
    });

    await expect(queryRunLedger(query(), deps({ historyStore: failing }))).rejects.toBeInstanceOf(
      LedgerUnavailableError,
    );
  });
});

describe('filters', () => {
  beforeEach(async () => {
    await store.record(
      historyEntry(1, { runId: fixtureRunId(1, 'ask'), taskType: 'ask', intentText: 'what' }),
    );
    await store.record(
      historyEntry(2, {
        taskOutcome: 'failed',
        status: 'failed',
        intentText: 'Bank-Statement',
        outcomeReason: 'A page took too long to load.',
      }),
    );
    await store.record(historyEntry(3, { taskOutcome: 'partial' }));
  });

  async function ids(q: Partial<LedgerQuery>): Promise<string[]> {
    return (await queryRunLedger(query(q), deps())).items.map((item) => item.runId);
  }

  it('filters by outcome', async () => {
    expect(await ids({ outcome: ['failed'] })).toEqual([fixtureRunId(2)]);
    expect(await ids({ outcome: ['partial', 'failed'] })).toEqual([
      fixtureRunId(3),
      fixtureRunId(2),
    ]);
  });

  it('filters by mode', async () => {
    expect(await ids({ mode: ['ask'] })).toEqual([fixtureRunId(1, 'ask')]);
    expect(await ids({ mode: ['run'] })).toEqual([fixtureRunId(3), fixtureRunId(2)]);
  });

  it('filters by text, case-insensitively, in the name or the run id', async () => {
    expect(await ids({ text: 'bank' })).toEqual([fixtureRunId(2)]);
    expect(await ids({ text: '%' })).toEqual([]);
  });

  it('filters by since and until', async () => {
    expect(await ids({ since: fixtureInstant(2), until: fixtureInstant(3) })).toEqual([
      fixtureRunId(2),
    ]);
  });

  it('filters by workflow and status exactly', async () => {
    expect(await ids({ workflow: 'Bank-Statement' })).toEqual([fixtureRunId(2)]);
    expect(await ids({ workflow: 'bank-statement' })).toEqual([]);
    expect(await ids({ status: 'failed' })).toEqual([fixtureRunId(2)]);
  });
});

describe('items', () => {
  it('carries the outcome, its reason, the document flag, task type and cost', async () => {
    await store.record(
      historyEntry(1, {
        costUsd: 0.25,
        taskOutcome: 'partial',
        briefId: 'brief-1',
        taskType: 'research',
        outcomeReason: 'Only 2 sources were readable.',
      }),
    );

    const [item] = (await queryRunLedger(query(), deps())).items;

    expect(Object.keys(item!)).toEqual([
      'kind',
      'runId',
      'workflowName',
      'status',
      'startedAt',
      'durationMs',
      'taskOutcome',
      'taskType',
      'costUsd',
      'hasDocument',
      'outcomeReason',
    ]);
    expect(item).toMatchObject({
      taskOutcome: 'partial',
      outcomeReason: 'Only 2 sources were readable.',
      costUsd: 0.25,
      hasDocument: true,
      taskType: 'research',
    });
  });

  it('reports hasDocument false and a null reason for a run that saved no document', async () => {
    await store.record(historyEntry(1));
    const [item] = (await queryRunLedger(query(), deps())).items;
    expect(item).toMatchObject({ hasDocument: false, outcomeReason: null });
  });
});

describe('active runs', () => {
  it('has no active region when the caller reports no runs in progress', async () => {
    await fileRun(5, { status: 'running' });
    const page = await queryRunLedger(query(), deps());
    expect(page.active).toEqual([]);
    expect(page.items).toEqual([]);
  });

  it('returns the reported runs separately, on the first page only', async () => {
    // Arrange
    const running = await fileRun(5, { status: 'running' });
    for (let i = 0; i < 3; i++) await store.record(historyEntry(i));
    const activeRuns = () =>
      Promise.resolve([{ runId: running, displayedState: 'running' as const }]);

    // Act
    const first = await queryRunLedger(query({ limit: 2 }), deps({ activeRuns }));
    const second = await queryRunLedger(
      query({ limit: 2, before: first.next! }),
      deps({ activeRuns }),
    );

    // Assert
    expect(first.items.map((item) => item.runId)).toEqual([fixtureRunId(2), fixtureRunId(1)]);
    expect(first.active.map((run) => [run.runId, run.displayedState])).toEqual([
      [running, 'running'],
    ]);
    expect(second.active).toEqual([]);
    expect(second.items.map((item) => item.runId)).toEqual([fixtureRunId(0)]);
  });

  it('takes the displayed state the host reports, and skips runs that already ended', async () => {
    const live = await fileRun(5, { status: 'running' });
    const ended = await fileRun(4, { status: 'completed' });

    const page = await queryRunLedger(
      query(),
      deps({
        activeRuns: () =>
          Promise.resolve([
            { runId: live, displayedState: 'waiting_for_you' },
            { runId: ended, displayedState: 'running' },
            {
              runId: fixtureRunId(9),
              displayedState: 'starting',
              workflowName: 'research',
              startedAt: fixtureInstant(9),
            },
            { runId: fixtureRunId(8), displayedState: 'running' },
          ]),
      }),
    );

    expect(page.active.map((run) => [run.runId, run.displayedState, run.status])).toEqual([
      [fixtureRunId(9), 'starting', 'running'],
      [live, 'waiting_for_you', 'running'],
    ]);
  });

  it('reads only the manifests of the runs reported as active', async () => {
    const live = await fileRun(5, { status: 'running' });
    await fileRun(4, { status: 'running' });
    const fs = countingFs();

    await queryRunLedger(
      query(),
      deps({ fs, activeRuns: () => Promise.resolve([{ runId: live, displayedState: 'running' }]) }),
    );

    expect(fs.reads).toEqual([join(runsDir, live, 'manifest.json')]);
  });

  it('ignores a host-reported run id that is not a well-formed run id', async () => {
    const page = await queryRunLedger(
      query(),
      deps({
        activeRuns: () =>
          Promise.resolve([
            {
              runId: '../outside',
              displayedState: 'running',
              workflowName: 'x',
              startedAt: fixtureInstant(1),
            },
          ]),
      }),
    );
    expect(page.active).toEqual([]);
  });

  it('treats a failing active-run source as no runs in progress', async () => {
    await store.record(historyEntry(1));
    const page = await queryRunLedger(
      query(),
      deps({ activeRuns: () => Promise.reject(new Error('lease dir unreadable')) }),
    );
    expect(page.active).toEqual([]);
    expect(page.items).toHaveLength(1);
  });

  it('leaves active runs out of an outcome filter, which they cannot match yet', async () => {
    const live = await fileRun(5, { status: 'running' });
    const page = await queryRunLedger(
      query({ outcome: ['failed'] }),
      deps({ activeRuns: () => Promise.resolve([{ runId: live, displayedState: 'running' }]) }),
    );
    expect(page.active).toEqual([]);
  });
});

describe('reconciliation', () => {
  it('runs first, and its failure never fails the page', async () => {
    await store.record(historyEntry(1));
    const reconcile = vi.fn(() => Promise.reject(new Error('locked')));

    const page = await queryRunLedger(query(), deps({ reconcile }));

    expect(reconcile).toHaveBeenCalledOnce();
    expect(page.items).toHaveLength(1);
  });
});

describe('cursors', () => {
  it('round-trips a position', () => {
    const key = { startedAt: fixtureInstant(5), runId: fixtureRunId(5) };
    expect(decodeLedgerCursor(encodeLedgerCursor(key))).toEqual(key);
  });

  it.each([
    ['not base64url', 'not a cursor!!', 'encoding'],
    ['base64url of non-JSON', Buffer.from('nope').toString('base64url'), 'encoding'],
    [
      'a foreign version',
      Buffer.from(JSON.stringify({ v: 2, started_at: fixtureInstant(1), run_id: 'r' })).toString(
        'base64url',
      ),
      'schema',
    ],
    [
      'a tampered timestamp',
      Buffer.from(JSON.stringify({ v: 1, started_at: 'yesterday', run_id: 'r' })).toString(
        'base64url',
      ),
      'schema',
    ],
    [
      'the retired source field',
      Buffer.from(
        JSON.stringify({ v: 1, started_at: fixtureInstant(1), run_id: 'r', source: 'files' }),
      ).toString('base64url'),
      'schema',
    ],
    [
      'the FEAT-065 cursor shape',
      Buffer.from('{"v":1,"s":"x","r":"y"}').toString('base64url'),
      'schema',
    ],
  ])('refuses %s with LedgerCursorError', (_label, cursor, reason) => {
    let caught: unknown;
    try {
      decodeLedgerCursor(cursor);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(LedgerCursorError);
    expect((caught as LedgerCursorError).reason).toBe(reason);
  });
});

describe('helpers', () => {
  it('orders newest first, then by run id descending, by binary comparison', () => {
    const keys = [
      { startedAt: 'b', runId: 'x' },
      { startedAt: 'b', runId: 'y' },
      { startedAt: 'a', runId: 'z' },
    ];
    expect([...keys].sort(compareNewestFirst).map((key) => key.runId)).toEqual(['y', 'x', 'z']);
  });
});
