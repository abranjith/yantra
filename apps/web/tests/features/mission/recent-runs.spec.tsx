/**
 * "Pick up where you left off" on Mission (FEAT-073 TASK-003).
 */

import { screen, waitFor, within } from '@testing-library/react';
import type { ListRunItem, RunRecoveryAssessment } from '@yantra/protocol';
import { describe, expect, it } from 'vitest';

import {
  RECENT_RUN_COUNT,
  modeLabel,
  recentRunMeta,
} from '../../../src/features/mission/RecentRuns.js';
import { FakeRpc, renderAt } from '../../support/fake-rpc.js';

const HOME = process.platform === 'win32' ? 'C:\\Users\\u' : '/home/u';

function run(overrides: Partial<ListRunItem> & { runId: string }): ListRunItem {
  return {
    kind: 'run',
    workflowName: 'Compare commuter e-bikes',
    status: 'completed',
    startedAt: '2026-11-25T14:02:00.000Z',
    durationMs: 252_000,
    taskOutcome: 'fulfilled',
    taskType: 'research',
    costUsd: 0.11,
    ...overrides,
  };
}

const RUNS: readonly ListRunItem[] = [
  run({ runId: 'r-research' }),
  run({
    runId: 'r-handoff',
    workflowName: 'Book a bike service slot',
    taskType: 'do',
    status: 'paused',
    taskOutcome: 'handoff',
    costUsd: 0.06,
  }),
  run({
    runId: 'r-workflow',
    workflowName: 'monthly-bills',
    taskType: 'run',
    taskOutcome: 'partial',
    outcomeReason: 'Step 3 found no statement for the month.',
    costUsd: null,
  }),
  run({ runId: 'r-fourth' }),
];

function recovery(runId: string, resumable: boolean): RunRecoveryAssessment {
  return {
    run_id: runId,
    resume: resumable
      ? { available: true, requires_consent: false }
      : { available: false, reason: 'Only saved workflow runs can be resumed.' },
    run_again: {
      prior: 'receipt',
      path: ['research'],
      argv: ['x'],
      pinned_argv: ['x'],
      cwd: HOME,
      effects: 'none',
      effect_reasons: [],
      notices: [],
    },
  };
}

function host(list: (() => unknown) | object, resumable: ReadonlySet<string> = new Set()) {
  return new FakeRpc()
    .answer('read.mission_context', { home: HOME, platform: process.platform })
    .answer('read.template.list', { schema: null, value: { items: [] }, next_cursor: null })
    .answer('read.effective_options', (params) => ({ path: params.path, mode: 'llm', options: [] }))
    .answer('read.onboarding_status', { config_exists: true })
    .answer('read.list', list)
    .answer('read.run_recovery', (params) =>
      recovery(params.run_id as string, resumable.has(params.run_id as string)),
    )
    .answer('inbox.list', { items: [], count: 0 })
    .answer('attendance.heartbeat', {});
}

function section(): HTMLElement | null {
  return screen.queryByRole('region', { name: 'Pick up where you left off' });
}

function card(runId: string): HTMLElement {
  return document.querySelector<HTMLElement>(`article[data-run="${runId}"]`)!;
}

describe('@no-llm recent runs', () => {
  it('shows the three newest runs as cards and asks for exactly three', async () => {
    const rpc = host({ items: RUNS, next_cursor: null });
    await renderAt('/mission', rpc);

    await waitFor(() => {
      expect(section()).not.toBeNull();
    });
    expect(document.querySelectorAll('article[data-run]')).toHaveLength(RECENT_RUN_COUNT);
    expect(card('r-fourth')).toBeNull();
    expect(rpc.paramsOf('read.list')[0]).toEqual({ target: 'runs', limit: RECENT_RUN_COUNT });
    expect(
      within(section()!).getByRole('link', { name: 'All runs in the Ledger →' }),
    ).toBeDefined();
  });

  it('draws a handoff in Rani as Needs you', async () => {
    await renderAt('/mission', host({ items: RUNS, next_cursor: null }));
    await waitFor(() => {
      expect(card('r-handoff')).not.toBeNull();
    });

    const badge = card('r-handoff').querySelector('[data-part="outcome"]')!;
    expect(badge.getAttribute('data-tone')).toBe('attention');
    expect(badge.textContent).toBe('Needs you');
  });

  it('says why a run did not simply finish, and nothing for a done run', async () => {
    await renderAt('/mission', host({ items: RUNS, next_cursor: null }));
    await waitFor(() => {
      expect(card('r-workflow')).not.toBeNull();
    });

    expect(card('r-workflow').querySelector('[data-part="outcome-reason"]')?.textContent).toBe(
      'Step 3 found no statement for the month.',
    );
    expect(card('r-workflow').querySelector('[data-part="outcome"]')?.textContent).toBe('Partial');
    expect(card('r-research').querySelector('[data-part="outcome-reason"]')).toBeNull();
  });

  it('sets a workflow run’s goal in mono and a model run’s in the body voice', async () => {
    await renderAt('/mission', host({ items: RUNS, next_cursor: null }));
    await waitFor(() => {
      expect(card('r-workflow')).not.toBeNull();
    });

    expect(card('r-workflow').querySelector('[data-part="goal"]')!.className).toContain(
      'type-engine',
    );
    expect(card('r-research').querySelector('[data-part="goal"]')!.className).not.toContain(
      'type-engine',
    );
    expect(within(card('r-workflow')).getByText('RUN')).toBeDefined();
  });

  it('offers Resume only where recovery says the run can resume, else Run again', async () => {
    await renderAt('/mission', host({ items: RUNS, next_cursor: null }, new Set(['r-handoff'])));

    const handoff = await waitFor(() => {
      const found = card('r-handoff');
      expect(found).not.toBeNull();
      return found;
    });
    await within(handoff).findByRole('button', { name: 'Resume' });
    const research = card('r-research');
    await waitFor(() => {
      expect(within(research).getByRole('link', { name: /Run again/u })).toBeDefined();
    });
    expect(within(research).queryByRole('button', { name: 'Resume' })).toBeNull();
    expect(
      within(research)
        .getByRole('link', { name: /Run again/u })
        .getAttribute('href'),
    ).toBe('/mission?from=r-research');
    expect(within(research).getByRole('link', { name: 'Open result' }).getAttribute('href')).toBe(
      '/runs/r-research',
    );
  });

  it('marks the clock-dependent line volatile', async () => {
    await renderAt('/mission', host({ items: RUNS, next_cursor: null }));
    await waitFor(() => {
      expect(card('r-research')).not.toBeNull();
    });

    expect(card('r-research').querySelector('[data-volatile]')?.textContent).toContain('$0.11');
  });

  it('leaves the section out when there are no runs', async () => {
    await renderAt('/mission', host({ items: [], next_cursor: null }));
    await screen.findByRole('heading', { name: 'What should Yantra find or do?' });
    await waitFor(() => {
      expect(screen.getAllByRole('radio').length).toBeGreaterThan(0);
    });

    expect(section()).toBeNull();
  });

  it('shows nothing when the list cannot be read, and the composer still works', async () => {
    await renderAt(
      '/mission',
      host(() => {
        throw new Error('read failed');
      }),
    );

    expect(await screen.findByRole('radio', { name: 'Ask' })).toBeDefined();
    expect(screen.getByRole('button', { name: /Start/u })).toBeDefined();
    expect(section()).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('@no-llm recent run words', () => {
  it('says the mode in the uppercase voice', () => {
    expect(modeLabel(run({ runId: 'a', taskType: 'ask' }))).toBe('ASK');
    const untyped: ListRunItem = { ...run({ runId: 'b' }) };
    delete (untyped as { taskType?: unknown }).taskType;
    expect(modeLabel(untyped)).toBe('RUN');
  });

  it('says "no model" for a workflow run without cost, and leaves cost out for others', () => {
    const now = new Date('2026-11-25T18:00:00.000Z');
    expect(recentRunMeta(run({ runId: 'w', taskType: 'run', costUsd: null }), now)).toContain(
      'no model',
    );
    expect(recentRunMeta(run({ runId: 'a', taskType: 'ask', costUsd: null }), now)).toHaveLength(2);
    expect(recentRunMeta(run({ runId: 'r', costUsd: 0.11 }), now)).toContain('$0.11');
    expect(recentRunMeta(run({ runId: 'r' }), now)).toContain('4 min 12 s');
  });
});
