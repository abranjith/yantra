/**
 * Library › Workflows as Interface Study 02 `Library` draws it (FEAT-073
 * TASK-009): a card per saved workflow with its description, what it asks
 * for, its last run and its schedule; the Run twin; the find field.
 */

import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type {
  ListResult,
  ListRunItem,
  ListWorkflowItem,
  RunLedgerPage,
  ScheduleRow,
} from '@yantra/protocol';
import { ReadListParams } from '@yantra/protocol';
import { formatInvocation } from '@yantra/protocol/commands';
import { describe, expect, it } from 'vitest';

import { displayInvocation } from '../../../src/features/cockpit/cli-twin.js';
import {
  lastRunWords,
  matchesFind,
  runTwinText,
  scheduleFor,
  scheduleWords,
} from '../../../src/features/library/workflow-cards-model.js';
import { WORKFLOWS_INTRO } from '../../../src/features/library/WorkflowCards.js';
import { expectNoAxeViolations } from '../../support/axe.js';
import { readAnswer } from '../../support/cli-documents.js';
import { FakeRpc, renderAt } from '../../support/fake-rpc.js';

const NOW = new Date('2026-12-04T12:00:00.000Z');

function workflow(
  name: string,
  description: string | null | undefined,
  stepCount = 5,
): ListWorkflowItem {
  return {
    kind: 'workflow',
    name,
    stepCount,
    securityClass: 'public',
    modifiedAt: '2026-11-24T09:00:00.000Z',
    ...(description === undefined ? {} : { description }),
  };
}

function run(name: string, taskOutcome: ListRunItem['taskOutcome']): ListRunItem {
  return {
    kind: 'run',
    runId: `20261203-${name}-aaaa`,
    workflowName: name,
    status: 'completed',
    startedAt: '2026-12-03T08:00:00.000Z',
    durationMs: 12_000,
    ...(taskOutcome === undefined ? {} : { taskOutcome }),
  };
}

function schedule(name: string, overrides: Partial<ScheduleRow> = {}): ScheduleRow {
  return {
    id: `sch-${name}`,
    workflowName: name,
    cronExpr: '0 8 * * *',
    params: {},
    notifyTarget: 'desktop',
    onConfirm: 'park',
    enabled: true,
    createdAt: '2026-11-20T08:00:00.000Z',
    lastFireAt: null,
    nextFireAt: '2026-12-05T08:00:00.000Z',
    pendingConfirmation: false,
    ...overrides,
  };
}

const WORKFLOWS = [
  workflow('monthly-bills', 'Downloads this month’s statements as PDFs.', 7),
  workflow('price-watch-orbit', 'Checks the Orbit Urban LT price and captures it.', 1),
  workflow('book-bike-service', null, 8),
];

const PARAMS: Record<string, string[]> = {
  'monthly-bills': ['month', 'account'],
  'price-watch-orbit': [],
  'book-bike-service': ['day', 'time'],
};

const LAST_RUNS: Record<string, ListRunItem | undefined> = {
  'monthly-bills': run('monthly-bills', 'handoff'),
  'price-watch-orbit': run('price-watch-orbit', 'fulfilled'),
  'book-bike-service': undefined,
};

const SCHEDULES = [
  schedule('monthly-bills', {
    cronExpr: '0 9 25 * *',
    params: { month: '2026-11', account: 'checking' },
  }),
];

function host(workflows: readonly ListWorkflowItem[] = WORKFLOWS): FakeRpc {
  return new FakeRpc()
    .answer('read.list', (params) => {
      const query = ReadListParams.parse(params);
      if (query.target === 'workflows') {
        const document: ListResult = { schemaVersion: '0.2', kind: 'list', items: [...workflows] };
        return document;
      }
      const last = query.workflow === undefined ? undefined : LAST_RUNS[query.workflow];
      const page: RunLedgerPage = {
        schemaVersion: '0.2',
        kind: 'list',
        items: last === undefined ? [] : [last],
        next_cursor: null,
        source: 'index',
      } as RunLedgerPage;
      return page;
    })
    .answer('read.workflow_params', (params) => ({
      name: params.name,
      params: (PARAMS[params.name as string] ?? []).map((key) => ({
        key,
        type: 'string',
        required: true,
        example: null,
      })),
    }))
    .answer('read.schedules', readAnswer('SchedulesResult', SCHEDULES))
    .answer('read.show', (params) =>
      readAnswer('ShowResult', {
        schemaVersion: '0.2',
        kind: 'show',
        item: {
          kind: 'workflow',
          name: (params.args as string[])[0],
          yaml: '{\n  "steps": []\n}',
          locatorCounts: {},
        },
      })(params),
    );
}

function card(name: string): HTMLElement {
  return document.querySelector<HTMLElement>(`article[data-workflow="${name}"]`)!;
}

async function openWorkflows(rpc = host()) {
  const rendered = await renderAt('/workflows', rpc);
  await screen.findByRole('heading', { name: 'monthly-bills' });
  await waitFor(() => {
    expect(within(card('monthly-bills')).getByText('month')).toBeDefined();
    expect(within(card('monthly-bills')).getByText('Handoff')).toBeDefined();
  });
  return rendered;
}

describe('@no-llm workflow card words', () => {
  it('writes the Run twin with known params, else bare', () => {
    expect(runTwinText('price-watch-orbit', {}, 'posix')).toBe('yantra run price-watch-orbit');
    expect(runTwinText('monthly-bills', { month: '2026-11', account: 'checking' }, 'posix')).toBe(
      'yantra run monthly-bills -p month=2026-11 -p account=checking',
    );
    expect(runTwinText('notes', { title: 'Two words' }, 'posix')).toBe(
      "yantra run notes -p 'title=Two words'",
    );
  });

  it('formats the Run twin through formatInvocation for each shell (REV-003)', () => {
    const invocation = displayInvocation(['run'], ['notes', '-p', "title=it's here"]);
    for (const shell of ['posix', 'powershell'] as const) {
      const expected = formatInvocation(invocation, shell);
      expect(expected.ok).toBe(true);
      if (expected.ok)
        expect(runTwinText('notes', { title: "it's here" }, shell)).toBe(expected.text);
    }
    expect(runTwinText('notes', { title: "it's here" }, 'powershell')).toBe(
      `yantra run notes -p '"title=it''s here"'`,
    );
    expect(runTwinText('notes', { title: "it's here" }, 'posix')).toBe(
      "yantra run notes -p 'title=it'\\''s here'",
    );
  });

  it('finds by name or description, any case', () => {
    const item = workflow('monthly-bills', 'Downloads statements as PDFs.');
    expect(matchesFind(item, '')).toBe(true);
    expect(matchesFind(item, 'MONTHLY')).toBe(true);
    expect(matchesFind(item, 'pdfs')).toBe(true);
    expect(matchesFind(item, 'parcel')).toBe(false);
    expect(matchesFind(workflow('x', null), 'pdf')).toBe(false);
  });

  it('says the schedule, what comes next, and when it waits for you', () => {
    expect(scheduleWords(undefined)).toBe('Not scheduled');
    expect(scheduleWords(schedule('a'), NOW)).toMatch(/^Daily at 08:00 · next /u);
    expect(scheduleWords(schedule('a', { pendingConfirmation: true }), NOW)).toBe(
      'Daily at 08:00 · waiting for you',
    );
    expect(scheduleWords(schedule('a', { enabled: false, nextFireAt: null }), NOW)).toBe(
      'Daily at 08:00 · paused',
    );
  });

  it('prefers an enabled schedule of the workflow', () => {
    const rows = [
      schedule('a', { id: 'off', enabled: false }),
      schedule('a', { id: 'on' }),
      schedule('b'),
    ];
    expect(scheduleFor(rows, 'a')?.id).toBe('on');
    expect(scheduleFor(rows, 'c')).toBeUndefined();
  });

  it('words the last run, or never run with the day it was saved', () => {
    const item = workflow('a', null);
    expect(lastRunWords(run('a', 'partial'), item, NOW)).toMatchObject({
      outcome: 'partial',
      word: 'Partial',
    });
    expect(lastRunWords(run('a', undefined), item, NOW)).toMatchObject({
      outcome: 'other',
      word: 'Completed',
    });
    expect(lastRunWords({ ...run('a', undefined), status: 'handoff' }, item, NOW)).toMatchObject({
      outcome: 'handoff',
      word: 'Handoff',
    });
    const never = lastRunWords(undefined, item, NOW);
    expect(never.outcome).toBe('never');
    expect(never.word).toBe('Never run');
    expect(never.when).toMatch(/^Saved /u);
  });
});

describe('@no-llm Library › Workflows cards', () => {
  it('draws a card per workflow with and without a description', async () => {
    await openWorkflows();
    expect(screen.getByText(WORKFLOWS_INTRO)).toBeDefined();
    expect(within(card('monthly-bills')).getByText(/statements as PDFs/u)).toBeDefined();
    expect(card('book-bike-service').querySelector('[data-part="description"]')).toBeNull();
    expect(within(card('monthly-bills')).getByText('7 steps')).toBeDefined();
    expect(within(card('price-watch-orbit')).getByText('1 step')).toBeDefined();
  });

  it('says Nothing for a workflow without params, and Never run for one never run', async () => {
    await openWorkflows();
    await waitFor(() => {
      expect(
        within(card('price-watch-orbit')).getByText('Nothing', { selector: 'span' }),
      ).toBeDefined();
    });
    const lastRun = card('book-bike-service').querySelector('[data-part="last-run"]')!;
    await waitFor(() => {
      expect(lastRun.textContent).toContain('Never run');
    });
    expect(lastRun.textContent).toContain('Saved');
  });

  it('asks the Ledger for the newest run of each workflow only', async () => {
    const rpc = host();
    await openWorkflows(rpc);
    const runQueries = rpc.paramsOf('read.list').filter((params) => params.target === 'runs');
    expect(runQueries).toContainEqual({ target: 'runs', workflow: 'monthly-bills', limit: 1 });
    expect(runQueries.every((params) => params.limit === 1)).toBe(true);
  });

  it('offers Edit schedule for a scheduled workflow and Schedule otherwise', async () => {
    await openWorkflows();
    expect(card('monthly-bills').querySelector('[data-part="schedule"]')!.textContent).toMatch(
      /^Monthly on the 25th, 09:00 · next /u,
    );
    expect(
      within(card('monthly-bills')).getByRole('button', { name: 'Edit schedule' }),
    ).toBeDefined();
    expect(card('price-watch-orbit').querySelector('[data-part="schedule"]')!.textContent).toBe(
      'Not scheduled',
    );
    expect(
      within(card('price-watch-orbit')).getByRole('button', { name: 'Schedule' }),
    ).toBeDefined();
  });

  it('opens the schedule form filled in from the workflow and its schedule', async () => {
    const user = userEvent.setup();
    await openWorkflows();
    await user.click(within(card('monthly-bills')).getByRole('button', { name: 'Edit schedule' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit schedule: monthly-bills' });
    expect(within(dialog).getByDisplayValue('monthly-bills')).toBeDefined();
    expect(within(dialog).getByDisplayValue('0 9 25 * *')).toBeDefined();
  });

  it('shows the Run twin on focus, with the schedule’s params', async () => {
    const user = userEvent.setup();
    await openWorkflows();
    const runButton = within(card('monthly-bills')).getByRole('button', { name: 'Run' });
    await user.tab();
    runButton.focus();
    // The first Tab lands in the top bar (History, FEAT-074), whose tooltip
    // closes after its delay; then only the Run twin is left.
    await waitFor(() => {
      expect(screen.getByRole('tooltip').textContent).toBe(
        'yantra run monthly-bills -p month=2026-11 -p account=checking',
      );
    });
  });

  it('opens Mission in Run mode with the workflow', async () => {
    const user = userEvent.setup();
    const rendered = await openWorkflows();
    await user.click(within(card('price-watch-orbit')).getByRole('button', { name: 'Run' }));
    await waitFor(() => {
      expect(rendered.router.state.location.pathname).toBe('/mission');
    });
    expect(rendered.router.state.location.search).toMatchObject({
      mode: 'run',
      goal: 'price-watch-orbit',
    });
  });

  it('links Save one from a run to the Ledger’s fulfilled Do runs', async () => {
    await openWorkflows();
    const link = screen.getByRole('link', { name: 'Save one from a run' });
    expect(link.getAttribute('href')).toMatch(/^\/runs\?/u);
    expect(link.getAttribute('href')).toContain('outcome=fulfilled');
    expect(link.getAttribute('href')).toContain('mode=do');
  });

  it('shows the steps through yantra show', async () => {
    const user = userEvent.setup();
    const rpc = host();
    await openWorkflows(rpc);
    await user.click(within(card('price-watch-orbit')).getByRole('button', { name: 'View steps' }));
    const dialog = await screen.findByRole('dialog', { name: 'Steps: price-watch-orbit' });
    await within(dialog).findByText(/"steps"/u);
    expect(rpc.paramsOf('read.show')).toEqual([{ args: ['price-watch-orbit'] }]);
  });

  it('filters by name and by description', async () => {
    const user = userEvent.setup();
    await openWorkflows();
    const find = screen.getByRole('searchbox', { name: 'Find a workflow' });
    await user.type(find, 'orbit');
    expect(card('price-watch-orbit')).not.toBeNull();
    expect(card('monthly-bills')).toBeNull();
    await user.clear(find);
    await user.type(find, 'statements');
    expect(card('monthly-bills')).not.toBeNull();
    expect(card('price-watch-orbit')).toBeNull();
    await user.clear(find);
    await user.type(find, 'nothing-like-this');
    expect(screen.getByText('No workflow matches “nothing-like-this”.')).toBeDefined();
  });

  it('says so when nothing is saved yet', async () => {
    await renderAt('/workflows', host([]));
    expect(
      await screen.findByText('No saved workflows yet. Save one from any fulfilled Do run.'),
    ).toBeDefined();
  });

  it('has no axe violations', async () => {
    const rendered = await openWorkflows();
    await expectNoAxeViolations(rendered.container);
  });
});
