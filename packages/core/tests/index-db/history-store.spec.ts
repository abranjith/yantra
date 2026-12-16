import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  SqliteHistoryStore,
  deriveHistoryEntry,
  type HistoryEntry,
  type RunFacts,
} from '../../src/index-db/history-store.js';
import { MIGRATIONS, SCHEMA_VERSION, runMigrations } from '../../src/index-db/migrations.js';
import { DatabaseSync } from '../../src/index-db/sqlite.js';

function makeDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  runMigrations(db);
  return db;
}

function entry(overrides: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    runId: 'run-1',
    taskType: 'ask',
    intentText: 'cheapest headphones',
    briefId: null,
    status: 'succeeded',
    startedAt: '2026-07-01T10:00:00.000Z',
    finishedAt: '2026-07-01T10:00:03.000Z',
    durationMs: 3000,
    costUsd: 0.02,
    provider: 'tavily',
    taskOutcome: null,
    ...overrides,
  };
}

describe('@no-llm SqliteHistoryStore', () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = makeDb();
  });

  afterEach(() => {
    db.close();
  });

  it('records a task and reads it back via list (round-trip)', async () => {
    const store = new SqliteHistoryStore({ db });

    const recorded = await store.record(entry());
    expect(recorded.isOk).toBe(true);

    const listed = await store.list();
    expect(listed.isOk).toBe(true);
    if (!listed.isOk) return;
    expect(listed.value).toHaveLength(1);
    expect(listed.value[0]).toMatchObject({
      runId: 'run-1',
      taskType: 'ask',
      intentText: 'cheapest headphones',
      status: 'succeeded',
      costUsd: 0.02,
      provider: 'tavily',
    });
  });

  it('upserts on duplicate run_id (resume overwrites, no duplicate row)', async () => {
    const store = new SqliteHistoryStore({ db });

    await store.record(entry({ status: 'failed', finishedAt: null, durationMs: null }));
    await store.record(entry({ status: 'succeeded', finishedAt: '2026-07-01T10:00:05.000Z' }));

    const listed = await store.list();
    if (!listed.isOk) throw new Error('list failed');
    expect(listed.value).toHaveLength(1);
    expect(listed.value[0]?.status).toBe('succeeded');
    expect(listed.value[0]?.finishedAt).toBe('2026-07-01T10:00:05.000Z');
  });

  it('lists most-recent first and honors the limit', async () => {
    const store = new SqliteHistoryStore({ db });
    await store.record(entry({ runId: 'a', startedAt: '2026-07-01T09:00:00.000Z' }));
    await store.record(entry({ runId: 'b', startedAt: '2026-07-01T11:00:00.000Z' }));
    await store.record(entry({ runId: 'c', startedAt: '2026-07-01T10:00:00.000Z' }));

    const listed = await store.list({ limit: 2 });
    if (!listed.isOk) throw new Error('list failed');
    expect(listed.value.map((e) => e.runId)).toEqual(['b', 'c']);
  });

  it('filters by task type and since', async () => {
    const store = new SqliteHistoryStore({ db });
    await store.record(
      entry({ runId: 'ask-old', taskType: 'ask', startedAt: '2026-06-01T00:00:00.000Z' }),
    );
    await store.record(
      entry({ runId: 'ask-new', taskType: 'ask', startedAt: '2026-07-02T00:00:00.000Z' }),
    );
    await store.record(
      entry({ runId: 'run-x', taskType: 'run', startedAt: '2026-07-02T00:00:00.000Z' }),
    );

    const asks = await store.list({ taskType: 'ask' });
    if (!asks.isOk) throw new Error('list failed');
    expect(asks.value.map((e) => e.runId).sort()).toEqual(['ask-new', 'ask-old']);

    const recent = await store.list({ since: '2026-07-01T00:00:00.000Z' });
    if (!recent.isOk) throw new Error('list failed');
    expect(recent.value.map((e) => e.runId).sort()).toEqual(['ask-new', 'run-x']);
  });

  it('rolls up cost by provider and day', async () => {
    const store = new SqliteHistoryStore({ db });
    await store.record(
      entry({
        runId: '1',
        startedAt: '2026-07-01T08:00:00.000Z',
        provider: 'tavily',
        costUsd: 0.01,
      }),
    );
    await store.record(
      entry({
        runId: '2',
        startedAt: '2026-07-01T20:00:00.000Z',
        provider: 'tavily',
        costUsd: 0.03,
      }),
    );
    await store.record(
      entry({
        runId: '3',
        startedAt: '2026-07-02T08:00:00.000Z',
        provider: 'brave',
        costUsd: 0.05,
      }),
    );
    await store.record(
      entry({ runId: '4', startedAt: '2026-07-02T09:00:00.000Z', provider: null, costUsd: null }),
    );

    const rollup = await store.usageRollup();
    if (!rollup.isOk) throw new Error('rollup failed');

    const tavilyDay1 = rollup.value.find((r) => r.day === '2026-07-01' && r.provider === 'tavily');
    expect(tavilyDay1).toMatchObject({ taskCount: 2, totalCostUsd: 0.04 });

    const braveDay2 = rollup.value.find((r) => r.day === '2026-07-02' && r.provider === 'brave');
    expect(braveDay2).toMatchObject({ taskCount: 1, totalCostUsd: 0.05 });

    const nullProvider = rollup.value.find((r) => r.day === '2026-07-02' && r.provider === null);
    expect(nullProvider).toMatchObject({ taskCount: 1, totalCostUsd: 0 });
  });

  it('returns an empty list when the store is empty', async () => {
    const store = new SqliteHistoryStore({ db });
    const listed = await store.list();
    if (!listed.isOk) throw new Error('list failed');
    expect(listed.value).toEqual([]);
  });
});

describe('@no-llm SqliteHistoryStore.rebuildFromRuns', () => {
  let runsDir: string;
  let db: DatabaseSync;

  beforeEach(async () => {
    runsDir = await mkdtemp(join(tmpdir(), 'yantra-runs-'));
    db = makeDb();
  });

  afterEach(async () => {
    db.close();
    await rm(runsDir, { recursive: true, force: true });
  });

  async function writeRun(
    name: string,
    manifest: unknown,
    brief?: unknown,
    artifactName = 'brief.json',
  ): Promise<void> {
    const runDir = join(runsDir, name);
    await mkdir(runDir, { recursive: true });
    await writeFile(join(runDir, 'manifest.json'), JSON.stringify(manifest), 'utf8');
    if (brief !== undefined) {
      await writeFile(join(runDir, artifactName), JSON.stringify(brief), 'utf8');
    }
  }

  it('reconstructs history from ask + workflow manifests, skipping junk dirs', async () => {
    await writeRun(
      'ask-run',
      {
        task_id: 't1',
        type: 'ask',
        query: 'best laptop',
        search_provider: 'brave',
        started_at: '2026-07-01T10:00:00.000Z',
        finished_at: '2026-07-01T10:00:04.000Z',
        status: 'ok',
      },
      { brief_id: 'brief-1', metadata: { usage: { cost_usd: 0.09 } } },
    );
    await writeRun('workflow-run', {
      runId: '20260701T120000Z-bank-abcd',
      workflowName: 'bank-statement',
      status: 'completed',
      startedAt: '2026-07-01T12:00:00.000Z',
      endedAt: '2026-07-01T12:00:30.000Z',
      durationMs: 30000,
    });
    // A dir with no manifest — must be skipped.
    await mkdir(join(runsDir, 'incomplete'), { recursive: true });

    const store = new SqliteHistoryStore({ db, runsDir });
    const result = await store.rebuildFromRuns();
    expect(result.isOk).toBe(true);
    if (!result.isOk) return;
    expect(result.value.rowCount).toBe(2);

    const listed = await store.list();
    if (!listed.isOk) return;
    const ask = listed.value.find((e) => e.runId === 'ask-run');
    expect(ask).toMatchObject({
      taskType: 'ask',
      intentText: 'best laptop',
      briefId: 'brief-1',
      costUsd: 0.09,
      provider: 'brave',
      durationMs: 4000,
    });
    const run = listed.value.find((e) => e.taskType === 'run');
    expect(run).toMatchObject({
      runId: '20260701T120000Z-bank-abcd',
      intentText: 'bank-statement',
      status: 'succeeded',
      durationMs: 30000,
    });
  });

  it('is idempotent — a second rebuild does not duplicate rows', async () => {
    await writeRun('ask-run', {
      type: 'ask',
      query: 'q',
      started_at: '2026-07-01T10:00:00.000Z',
      finished_at: '2026-07-01T10:00:01.000Z',
      status: 'ok',
    });
    const store = new SqliteHistoryStore({ db, runsDir });
    await store.rebuildFromRuns();
    const second = await store.rebuildFromRuns();
    expect(second.isOk).toBe(true);
    const listed = await store.list();
    if (!listed.isOk) return;
    expect(listed.value).toHaveLength(1);
  });

  it('indexes an agentic templated report under its title and report id', async () => {
    await writeRun(
      'templated-run',
      {
        runId: 'templated-run',
        runKind: 'agentic',
        workflowName: 'research',
        status: 'completed',
        startedAt: '2026-07-31T10:00:00.000Z',
        endedAt: '2026-07-31T10:00:02.000Z',
        agent: { provider: 'fixture' },
      },
      {
        report_id: 'report-1',
        title: 'Weekly executive update',
        metadata: { usage: { cost_usd: 0.12 } },
      },
      'document.json',
    );
    const store = new SqliteHistoryStore({ db, runsDir });
    expect((await store.rebuildFromRuns()).isOk).toBe(true);
    const listed = await store.list();
    if (!listed.isOk) throw new Error('list failed');
    expect(listed.value[0]).toMatchObject({
      taskType: 'research',
      intentText: 'Weekly executive update',
      briefId: 'report-1',
      costUsd: 0.12,
      provider: 'fixture',
    });
  });

  it('records a single completed run from its run dir (record-on-completion path)', async () => {
    await writeRun(
      'ask-1',
      {
        type: 'ask',
        query: 'hello world',
        search_provider: 'tavily',
        started_at: '2026-07-01T10:00:00.000Z',
        finished_at: '2026-07-01T10:00:02.000Z',
        status: 'ok',
      },
      { brief_id: 'b-1', metadata: { usage: { cost_usd: 0.04 } } },
    );

    const store = new SqliteHistoryStore({ db, runsDir });
    const recorded = await store.recordFromRunDir('ask-1');
    expect(recorded.isOk).toBe(true);
    if (recorded.isOk) expect(recorded.value).toBe(true);

    const listed = await store.list();
    if (!listed.isOk) return;
    expect(listed.value).toHaveLength(1);
    expect(listed.value[0]).toMatchObject({ runId: 'ask-1', briefId: 'b-1', costUsd: 0.04 });
  });

  it('recordFromRunDir returns ok(false) for a missing manifest', async () => {
    const store = new SqliteHistoryStore({ db, runsDir });
    const recorded = await store.recordFromRunDir('nope');
    expect(recorded.isOk).toBe(true);
    if (recorded.isOk) expect(recorded.value).toBe(false);
  });

  it('records a research run with only disclosed notices as Done, and one that fell short as Partial', async () => {
    const pipeline = (topic: string) => ({
      task_id: topic,
      type: 'research',
      topic,
      started_at: '2026-07-02T00:00:00.000Z',
      finished_at: '2026-07-02T00:01:00.000Z',
      status: 'partial',
    });
    const notice = (kind: string, reason: string) => ({ kind, reason, source: 'x' });
    await writeRun('disclosed', pipeline('disclosed'), {
      brief_id: 'b1',
      notices: [
        notice('fetch_failed', 'A page could not be loaded.'),
        notice('source_excluded', 'An off-topic source was dropped.'),
      ],
    });
    await writeRun('short', pipeline('short'), {
      brief_id: 'b2',
      notices: [
        notice('fetch_failed', 'A page could not be loaded.'),
        notice('limited_evidence', 'Only 2 sources were readable.'),
      ],
    });
    const store = new SqliteHistoryStore({ db, runsDir });

    expect((await store.rebuildFromRuns()).isOk).toBe(true);

    const listed = await store.list();
    const rows = Object.fromEntries(
      (listed.isOk ? listed.value : []).map((row) => [
        row.runId,
        [row.taskOutcome, row.status, row.outcomeReason],
      ]),
    );
    expect(rows).toEqual({
      disclosed: ['fulfilled', 'succeeded', null],
      short: ['partial', 'succeeded', 'Only 2 sources were readable.'],
    });
  });

  it('records why a pipeline run failed from the reason its manifest carries', async () => {
    await writeRun('failed', {
      task_id: 'f',
      type: 'ask',
      query: 'q',
      started_at: '2026-07-02T00:00:00.000Z',
      finished_at: '2026-07-02T00:00:05.000Z',
      status: 'failed',
      failure_class: 'network_error',
      failure_reason: 'getaddrinfo ENOTFOUND api.example.test',
    });
    const store = new SqliteHistoryStore({ db, runsDir });

    expect((await store.rebuildFromRuns()).isOk).toBe(true);

    const listed = await store.list();
    expect(listed.isOk && listed.value[0]).toMatchObject({
      taskOutcome: 'failed',
      status: 'failed',
      outcomeReason: 'getaddrinfo ENOTFOUND api.example.test.',
    });
  });

  it('returns zero rows when the runs directory is absent', async () => {
    const store = new SqliteHistoryStore({ db, runsDir: join(runsDir, 'does-not-exist') });
    const result = await store.rebuildFromRuns();
    expect(result.isOk).toBe(true);
    if (!result.isOk) return;
    expect(result.value.rowCount).toBe(0);
  });
});

describe('@no-llm deriveHistoryEntry', () => {
  it('maps a failed ask manifest status to failed', () => {
    const e = deriveHistoryEntry(
      'r',
      { type: 'ask', query: 'q', started_at: '2026-07-01T00:00:00.000Z', status: 'failed' },
      null,
    );
    expect(e?.status).toBe('failed');
  });

  it('maps a partial ask manifest status to succeeded', () => {
    const e = deriveHistoryEntry(
      'r',
      { type: 'ask', query: 'q', started_at: '2026-07-01T00:00:00.000Z', status: 'partial' },
      null,
    );
    expect(e?.status).toBe('succeeded');
  });

  it('maps workflow statuses (paused → handoff, aborted → aborted)', () => {
    const paused = deriveHistoryEntry(
      'r',
      { workflowName: 'w', status: 'paused', startedAt: '2026-07-01T00:00:00.000Z' },
      null,
    );
    expect(paused?.status).toBe('handoff');
    const aborted = deriveHistoryEntry(
      'r',
      { workflowName: 'w', status: 'aborted', startedAt: '2026-07-01T00:00:00.000Z' },
      null,
    );
    expect(aborted?.status).toBe('aborted');
  });

  it('returns null for a non-terminal (running) workflow manifest', () => {
    const e = deriveHistoryEntry(
      'r',
      { workflowName: 'w', status: 'running', startedAt: '2026-07-01T00:00:00.000Z' },
      null,
    );
    expect(e).toBeNull();
  });

  it('returns null for an unrecognized manifest shape', () => {
    expect(deriveHistoryEntry('r', { foo: 'bar' }, null)).toBeNull();
  });

  it('takes a research manifest goal from its topic', () => {
    const e = deriveHistoryEntry(
      'r',
      {
        type: 'research',
        topic: "today's top tech news",
        search_provider: 'duckduckgo',
        started_at: '2026-12-12T17:55:47.902Z',
        finished_at: '2026-12-12T17:56:11.383Z',
        status: 'failed',
      },
      null,
    );
    expect(e).toMatchObject({
      runId: 'r',
      taskType: 'research',
      intentText: "today's top tech news",
      status: 'failed',
      durationMs: 23_481,
      provider: 'duckduckgo',
    });
  });

  it('prefers the ask query, and falls back to an empty goal when neither is a string', () => {
    const started = '2026-07-01T00:00:00.000Z';
    expect(
      deriveHistoryEntry('r', { type: 'ask', query: 'q', topic: 't', started_at: started }, null)
        ?.intentText,
    ).toBe('q');
    expect(
      deriveHistoryEntry('r', { type: 'research', topic: 42, started_at: started }, null)
        ?.intentText,
    ).toBe('');
  });

  it('reads the outcome word a pipeline manifest carries, else the one its status implies', () => {
    const base = { type: 'research', topic: 't', started_at: '2026-07-01T00:00:00.000Z' };
    const outcome = (extra: Record<string, unknown>) =>
      deriveHistoryEntry('r', { ...base, ...extra }, null)?.taskOutcome;
    expect(outcome({ taskOutcome: 'partial' })).toBe('partial');
    expect(outcome({ taskOutcome: 'published', status: 'failed' })).toBe('failed');
    expect(outcome({ status: 'partial' })).toBe('partial');
    expect(outcome({ status: 'ok' })).toBe('fulfilled');
    expect(outcome({})).toBe('fulfilled');
  });
});

describe('@no-llm one outcome and its reason per run', () => {
  const started = '2026-07-01T00:00:00.000Z';
  const research = { type: 'research', topic: 't', started_at: started };
  const noTerminal = {
    terminationReason: null,
    failureClass: null,
    message: null,
    blocker: null,
  } as const;

  function facts(extra: Partial<RunFacts> = {}): RunFacts {
    return { briefId: 'b1', costUsd: null, ...extra };
  }

  it('makes a saved Brief partial only when it carries a shortfall notice', () => {
    const fellShort = deriveHistoryEntry(
      'r',
      { ...research, status: 'partial' },
      facts({ shortfalls: ['Only 1 source supported the answer.'] }),
    );
    const disclosedOnly = deriveHistoryEntry(
      'r',
      { ...research, status: 'partial', taskOutcome: 'partial' },
      facts({ shortfalls: [] }),
    );

    expect(fellShort).toMatchObject({
      taskOutcome: 'partial',
      status: 'succeeded',
      outcomeReason: 'Only 1 source supported the answer.',
    });
    expect(disclosedOnly).toMatchObject({
      taskOutcome: 'fulfilled',
      status: 'succeeded',
      outcomeReason: null,
    });
  });

  it('keeps the recorded outcome when the Brief notices are unknown', () => {
    const entry = deriveHistoryEntry('r', { ...research, taskOutcome: 'partial' }, facts());
    expect(entry?.taskOutcome).toBe('partial');
    expect(entry?.outcomeReason).toBe('The result is missing part of what was asked.');
  });

  it('keeps an interrupted run partial, and says it was interrupted', () => {
    const entry = deriveHistoryEntry(
      'r',
      { ...research, taskOutcome: 'partial', executionState: 'interrupted' },
      facts({ shortfalls: [] }),
    );
    expect(entry).toMatchObject({
      taskOutcome: 'partial',
      outcomeReason: 'Interrupted after saving part of the result.',
    });
  });

  it('says why a failed pipeline run failed, from its terminal facts', () => {
    const entry = deriveHistoryEntry(
      'r',
      { ...research, status: 'failed' },
      facts({
        briefId: null,
        terminal: { ...noTerminal, failureClass: 'unexpected', message: 'search provider down' },
      }),
    );
    expect(entry).toMatchObject({
      taskOutcome: 'failed',
      status: 'failed',
      outcomeReason: 'search provider down.',
    });
  });

  it('lets the status follow the outcome, never contradict it', () => {
    const entry = deriveHistoryEntry(
      'r',
      { workflowName: 'w', status: 'failed', taskOutcome: 'partial', startedAt: started },
      null,
    );
    expect(entry).toMatchObject({ taskOutcome: 'partial', status: 'succeeded' });
  });

  it.each([
    ['completed', 'fulfilled', 'succeeded', null],
    ['paused', 'handoff', 'handoff', 'It needs your input to continue.'],
    ['aborted', 'aborted', 'aborted', 'You stopped the run.'],
    ['failed', 'failed', 'failed', 'Nothing usable was saved.'],
  ] as const)(
    'gives a workflow run that ended %s the outcome %s',
    (manifestStatus, outcome, status, reason) => {
      const entry = deriveHistoryEntry(
        'r',
        { workflowName: 'w', status: manifestStatus, startedAt: started },
        null,
      );
      expect(entry).toMatchObject({ taskOutcome: outcome, status, outcomeReason: reason });
    },
  );

  it('words a workflow failure by its failure class', () => {
    const entry = deriveHistoryEntry(
      'r',
      { workflowName: 'w', status: 'failed', startedAt: started },
      facts({ briefId: null, terminal: { ...noTerminal, failureClass: 'navigation_timeout' } }),
    );
    expect(entry?.outcomeReason).toBe('A page took too long to load.');
  });

  it('reads a workflow-shaped manifest as a workflow even when it also has a type', () => {
    const entry = deriveHistoryEntry(
      'r',
      {
        workflowName: 'research',
        runKind: 'agentic',
        type: 'research',
        status: 'completed',
        startedAt: started,
      },
      null,
    );
    expect(entry).toMatchObject({ taskType: 'research', taskOutcome: 'fulfilled' });
  });
});

describe('@no-llm history task outcome (FEAT-054)', () => {
  let runsDir: string;

  beforeEach(async () => {
    runsDir = await mkdtemp(join(tmpdir(), 'yantra-outcome-runs-'));
  });

  afterEach(async () => {
    await rm(runsDir, { recursive: true, force: true });
  });

  it('migrates an index created before the column, keeping rows with a null outcome', async () => {
    const db = new DatabaseSync(':memory:');
    for (const migration of MIGRATIONS.filter((item) => item.version <= 3)) {
      migration.up(db);
      db.exec(`PRAGMA user_version = ${migration.version}`);
    }
    db.prepare(
      `INSERT INTO history (run_id, task_type, intent_text, brief_id, status, started_at,
         finished_at, duration_ms, cost_usd, provider)
       VALUES ('old-run', 'do', 'fill the form', NULL, 'succeeded',
         '2026-07-01T10:00:00.000Z', NULL, NULL, NULL, NULL)`,
    ).run();

    expect(runMigrations(db)).toBe(SCHEMA_VERSION);
    const store = new SqliteHistoryStore({ db });
    const listed = await store.list();
    expect(listed.isOk && listed.value).toEqual([
      expect.objectContaining({ runId: 'old-run', taskOutcome: null }),
    ]);
    expect(() =>
      db.prepare("UPDATE history SET task_outcome = 'published' WHERE run_id = 'old-run'").run(),
    ).toThrow();
    db.close();
  });

  it('round-trips a recorded outcome word', async () => {
    const db = makeDb();
    const store = new SqliteHistoryStore({ db });
    await store.record(entry({ runId: 'new-run', taskType: 'do', taskOutcome: 'partial' }));
    const listed = await store.list();
    expect(listed.isOk && listed.value[0]?.taskOutcome).toBe('partial');
    db.close();
  });

  it('fills the column for every run, from the recorded word or the status', async () => {
    const write = async (name: string, manifest: unknown) => {
      await mkdir(join(runsDir, name), { recursive: true });
      await writeFile(join(runsDir, name, 'manifest.json'), JSON.stringify(manifest), 'utf8');
    };
    const agentic = {
      workflowName: 'do',
      runKind: 'agentic',
      status: 'failed',
      startedAt: '2026-10-15T12:00:00.000Z',
      endedAt: '2026-10-15T12:13:04.000Z',
    };
    await write('new-run', { ...agentic, runId: 'new-run', taskOutcome: 'partial' });
    await write('old-run', { ...agentic, runId: 'old-run', status: 'completed' });
    await write('junk-run', { ...agentic, runId: 'junk-run', taskOutcome: 'published' });
    const db = makeDb();
    const store = new SqliteHistoryStore({ db, runsDir });

    expect((await store.rebuildFromRuns()).isOk).toBe(true);

    const listed = await store.list();
    const byId = new Map(
      (listed.isOk ? listed.value : []).map((item) => [item.runId, item.taskOutcome]),
    );
    // Every row has an outcome: the recorded word, else the one the status implies.
    expect(Object.fromEntries(byId)).toEqual({
      'new-run': 'partial',
      'old-run': 'fulfilled',
      'junk-run': 'failed',
    });
    db.close();
  });
});
