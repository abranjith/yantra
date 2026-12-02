/**
 * The Ledger's preview pane (FEAT-073 TASK-006).
 */

import { act, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ListRunItem, RunRecoveryAssessment, RunResultView } from '@yantra/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  PREVIEW_ROWS,
  artifactChips,
  previewRows,
} from '../../../src/features/ledger/LedgerPreview.js';
import { expectNoAxeViolations } from '../../support/axe.js';
import { brief, briefView, runView } from '../../support/briefs.js';
import { FakeRpc, renderAt } from '../../support/fake-rpc.js';
import {
  installIntersectionObserver,
  resetIntersectionObservers,
} from '../../support/intersection-observer.js';
import { useFixedLayout } from '../../support/layout.js';

useFixedLayout(1440, 900);

beforeEach(() => {
  installIntersectionObserver();
});

afterEach(() => {
  resetIntersectionObservers();
});

const HOME = process.platform === 'win32' ? 'C:\\Users\\u' : '/home/u';
const A = '20261126T140000Z-research-aaaaaaaa';
const B = '20261126T130000Z-run-bbbbbbbb';

function item(runId: string, overrides: Partial<ListRunItem> = {}): ListRunItem {
  return {
    kind: 'run',
    runId,
    workflowName: `Goal of ${runId.slice(-8)}`,
    status: 'completed',
    startedAt: new Date().toISOString(),
    durationMs: 1000,
    taskOutcome: 'fulfilled',
    taskType: 'research',
    costUsd: 0.11,
    ...overrides,
  };
}

const CONDITIONS = Array.from({ length: 8 }, (_, index) => ({
  name: `Condition ${String(index + 1)}`,
  value: 'holds',
  status: index === 6 ? 'violated' : index === 7 ? 'unverified' : 'verified',
  citations: [1],
}));

function viewOf(runId: string): RunResultView {
  return runId === A
    ? briefView(brief({ constraints: CONDITIONS }), { run_id: runId, mode: 'research' })
    : runView({
        run_id: runId,
        mode: 'run',
        title: 'monthly-bills',
        document: { kind: 'none' },
        terminal: {
          source: 'run_outcome',
          message: 'The bank asked for a sign-in check.',
          safest_next_action: 'Sign in, then resume.',
        },
      });
}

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

function host(options: { readonly failFor?: string; readonly resumable?: string } = {}) {
  const rpc = new FakeRpc()
    .answer('read.list', {
      schemaVersion: '0.2',
      kind: 'list',
      items: [item(A), item(B, { taskType: 'run', workflowName: 'monthly-bills' })],
      next_cursor: null,
      source: 'index',
      active: [],
    })
    .answer('read.mission_context', { home: HOME, platform: process.platform })
    .answer('read.run_result', (params) => {
      if (params.run_id === options.failFor) throw new Error('unreadable');
      return viewOf(params.run_id as string);
    })
    .answer('read.run_recovery', (params) =>
      recovery(params.run_id as string, params.run_id === options.resumable),
    );
  return rpc;
}

function pane(): HTMLElement {
  return screen.getByRole('complementary', { name: 'Selected run' });
}

describe('@no-llm Ledger preview', () => {
  it('says to select a run while nothing is selected, and selects nothing by default', async () => {
    const rpc = host();
    await renderAt('/runs', rpc);
    await screen.findByText(`Goal of ${A.slice(-8)}`);

    expect(within(pane()).getByText('Select a run to see what it found.')).toBeDefined();
    expect(rpc.paramsOf('read.run_result')).toHaveLength(0);
  });

  it('loads the selected run, with up to six conditions then "+N more"', async () => {
    const rpc = host();
    await renderAt('/runs', rpc);

    await userEvent.click(await screen.findByText(`Goal of ${A.slice(-8)}`));

    await within(pane()).findByRole('heading', { name: `Goal of ${A.slice(-8)}` });
    const rows = pane().querySelectorAll('[data-part="conditions"] li:not([data-part="more"])');
    expect(rows).toHaveLength(PREVIEW_ROWS);
    expect(within(pane()).getByText('+2 more')).toBeDefined();
    expect(within(pane()).getAllByText('Verified').length).toBeGreaterThan(0);
    expect(within(pane()).getByRole('link', { name: 'Open result' }).getAttribute('href')).toBe(
      `/runs/${A}`,
    );
    expect(within(pane()).getByRole('link', { name: 'Audit' }).getAttribute('href')).toBe(
      `/runs/${A}/audit`,
    );
    expect(pane().querySelector('[data-part="command"]')?.textContent).toBe(`yantra show ${A}`);
  });

  it('restores the selection from ?selected= on load', async () => {
    await renderAt(`/runs?selected=${A}`, host());

    await within(pane()).findByRole('heading', { name: `Goal of ${A.slice(-8)}` });
    const grid = screen.getByRole('grid', { name: 'History' });
    const selected = grid.querySelector('[aria-selected="true"]');
    expect(selected?.textContent).toContain(`Goal of ${A.slice(-8)}`);
  });

  it('shows why a run without a document ended and its outputs', async () => {
    await renderAt(`/runs?selected=${B}`, host());

    await within(pane()).findByText('Why it ended');
    expect(within(pane()).getByText('The bank asked for a sign-in check.')).toBeDefined();
    expect(within(pane()).getByText('Next: Sign in, then resume.')).toBeDefined();
    expect(within(pane()).getByRole('heading', { name: 'monthly-bills' }).className).toContain(
      'type-engine',
    );
  });

  it('says it could not read the run, and Retry reads it again', async () => {
    const rpc = host({ failFor: A });
    await renderAt(`/runs?selected=${A}`, rpc);

    await within(pane()).findByText('Couldn’t read this run.');
    const before = rpc.paramsOf('read.run_result').length;
    await userEvent.click(within(pane()).getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(rpc.paramsOf('read.run_result').length).toBeGreaterThan(before);
    });
  });

  it('offers Resume only when recovery says the run can resume', async () => {
    await renderAt(`/runs?selected=${B}`, host({ resumable: B }));
    expect(await within(pane()).findByRole('button', { name: 'Resume' })).toBeDefined();

    await act(async () => {
      await userEvent.click(screen.getByText(`Goal of ${A.slice(-8)}`));
    });
    await within(pane()).findByRole('link', { name: /Run again/u });
    expect(within(pane()).queryByRole('button', { name: 'Resume' })).toBeNull();
  });

  it('switching the selection reads the newer run and shows only it', async () => {
    const rpc = host();
    await renderAt(`/runs?selected=${A}`, rpc);
    await within(pane()).findByRole('heading', { name: `Goal of ${A.slice(-8)}` });

    await userEvent.click(screen.getByText('monthly-bills'));

    await within(pane()).findByRole('heading', { name: 'monthly-bills' });
    expect(within(pane()).queryByRole('heading', { name: `Goal of ${A.slice(-8)}` })).toBeNull();
    expect(rpc.paramsOf('read.run_result').map((params) => params.run_id)).toEqual([A, B]);
  });

  it('has no axe violations with a run selected', async () => {
    const { container } = await renderAt(`/runs?selected=${A}`, host());
    await within(pane()).findByRole('heading', { name: `Goal of ${A.slice(-8)}` });

    await expectNoAxeViolations(container);
  });
});

describe('@no-llm preview words', () => {
  it('words each condition and requirement status', () => {
    const view = briefView(
      brief({
        constraints: [
          { name: 'Price', value: 'under $2,500', status: 'verified', citations: [1] },
          { name: 'Brakes', value: 'hydraulic', status: 'unverified', citations: [] },
        ],
        requirements: [
          {
            id: 'deliverable',
            label: 'Five listings',
            status: 'unmet',
            reason: null,
            declared_in: 1,
          },
        ],
      }),
    );

    expect(previewRows(view)).toEqual([
      { status: 'Verified', tone: 'met', label: 'Price under $2,500' },
      { status: 'Unverified', tone: 'open', label: 'Brakes hydraulic' },
      { status: 'Not met', tone: 'failed', label: 'Five listings' },
    ]);
    expect(previewRows(runView({ document: { kind: 'none' } }))).toEqual([]);
  });

  it('names the public files only', () => {
    const view = briefView(brief(), {
      artifacts: [
        {
          path: 'captures/a.png',
          entry_id: 'captures/*.png',
          exposure: 'view',
          viewer: 'image',
          bytes: 1,
          modified_at: '2026-11-01T00:00:00.000Z',
          over_inline_cap: false,
        },
        {
          path: 'captures/b.png',
          entry_id: 'captures/*.png',
          exposure: 'view',
          viewer: 'image',
          bytes: 1,
          modified_at: '2026-11-01T00:00:00.000Z',
          over_inline_cap: false,
        },
      ],
      report: { exists: true, bytes: 10 },
    });

    expect(artifactChips(view)).toEqual(['Brief', 'report.md', '2 captures']);
  });
});
