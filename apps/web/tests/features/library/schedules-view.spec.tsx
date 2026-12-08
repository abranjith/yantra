/**
 * Library › Schedules as Interface Study 02 `Library-schedules` draws it
 * (FEAT-073 TASK-011): the scheduler's state, the week strip, each
 * schedule's row, its actions and its twin.
 */

import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type {
  CommandInvocation,
  DaemonStatusResult,
  ListRunItem,
  ScheduleRow,
} from '@yantra/protocol';
import { formatInvocation } from '@yantra/protocol/commands';
import { describe, expect, it } from 'vitest';

import { displayInvocation } from '../../../src/features/cockpit/cli-twin.js';
import {
  inputWords,
  SCHEDULES_INTRO,
  scheduleTwinText,
} from '../../../src/features/library/SchedulesView.js';
import { localDayKey } from '../../../src/features/library/week-strip.js';
import { expectNoAxeViolations } from '../../support/axe.js';
import { readAnswer } from '../../support/cli-documents.js';
import { FakeRpc, renderAt } from '../../support/fake-rpc.js';

const NOW = new Date();

function inHours(hours: number): string {
  return new Date(NOW.getTime() + hours * 60 * 60 * 1000).toISOString();
}

function row(overrides: Partial<ScheduleRow>): ScheduleRow {
  return {
    id: 'sch-price',
    workflowName: 'price-watch-orbit',
    cronExpr: '0 8 * * *',
    params: {},
    notifyTarget: 'desktop',
    onConfirm: 'pause-and-notify',
    enabled: true,
    createdAt: '2026-11-20T08:00:00.000Z',
    lastFireAt: null,
    nextFireAt: inHours(20),
    pendingConfirmation: false,
    upcoming: [inHours(20), inHours(44)],
    ...overrides,
  };
}

const ROWS: ScheduleRow[] = [
  row({}),
  row({
    id: 'sch-bills',
    workflowName: 'monthly-bills',
    cronExpr: '0 9 25 * *',
    params: { account: 'checking' },
    lastFireAt: NOW.toISOString(),
    pendingConfirmation: true,
    upcoming: [],
  }),
  row({
    id: 'sch-books',
    workflowName: 'renew-library-books',
    cronExpr: '30 7 * * 1',
    params: { days: '7' },
    notifyTarget: 'file',
    upcoming: [inHours(100)],
  }),
];

function lastRun(name: string): ListRunItem | null {
  if (name !== 'renew-library-books') return null;
  return {
    kind: 'run',
    runId: '20261123-renew',
    workflowName: name,
    status: 'completed',
    startedAt: '2026-11-23T07:30:00.000Z',
    durationMs: 30_000,
    taskOutcome: 'partial',
  };
}

function host(running: boolean, rows: readonly ScheduleRow[] = ROWS): FakeRpc {
  const status: DaemonStatusResult = {
    running,
    pid: running ? 4242 : null,
    schedulesLoaded: rows.length,
    nextFires: [],
    pendingConfirmations: 1,
  };
  return new FakeRpc()
    .answer('read.schedules', readAnswer('SchedulesResult', rows))
    .answer('read.daemon.status', readAnswer('DaemonStatusResult', status))
    .answer('read.list', (params) => {
      const last = lastRun(params.workflow as string);
      return {
        schemaVersion: '0.2',
        kind: 'list',
        items: last === null ? [] : [last],
        next_cursor: null,
        source: 'index',
      };
    })
    .answer('command.invoke', (params) => {
      const invocation = params.invocation as CommandInvocation;
      return {
        invocation_id: invocation.invocation_id,
        state: 'queued',
        execution_class: 'run',
        path: invocation.path,
        run_id: null,
        queued_at: NOW.toISOString(),
        review: null,
        result: null,
      };
    })
    .answer('read.invocation', (params) => ({
      invocation_id: params.invocation_id,
      state: 'queued',
      execution_class: 'run',
      path: ['run'],
      position: 1,
      run_id: null,
      queued_at: NOW.toISOString(),
      review: null,
      result: null,
    }));
}

function item(name: string): HTMLElement {
  return document.querySelector<HTMLElement>(`li[data-schedule="${name}"]`)!;
}

async function openSchedules(rpc = host(true)) {
  const rendered = await renderAt('/schedules', rpc);
  await screen.findByRole('heading', { name: 'All schedules' });
  await waitFor(() => {
    expect(item('renew-library-books').querySelector('[data-part="last"]')!.textContent).toContain(
      'Partial',
    );
  });
  return rendered;
}

describe('@no-llm schedule words', () => {
  it('writes inputs as k=v, or none', () => {
    expect(inputWords({})).toBe('none');
    expect(inputWords({ account: 'checking', days: '7' })).toBe('account=checking days=7');
  });

  it('writes the twin with params and a non-default alert only', () => {
    expect(scheduleTwinText(ROWS[0]!, 'posix')).toBe(
      "yantra schedule price-watch-orbit --cron '0 8 * * *'",
    );
    expect(scheduleTwinText(ROWS[1]!, 'posix')).toBe(
      "yantra schedule monthly-bills --cron '0 9 25 * *' -p account=checking",
    );
    expect(scheduleTwinText(ROWS[2]!, 'posix')).toBe(
      "yantra schedule renew-library-books --cron '30 7 * * 1' -p days=7 --notify file",
    );
  });

  it('formats the twin through formatInvocation for each shell (REV-003)', () => {
    const quoted = { ...ROWS[1]!, params: { note: "it's" } };
    const invocation = displayInvocation(
      ['schedule'],
      ['monthly-bills', '--cron', '0 9 25 * *', '-p', "note=it's"],
    );
    for (const shell of ['posix', 'powershell'] as const) {
      const expected = formatInvocation(invocation, shell);
      expect(expected.ok).toBe(true);
      if (expected.ok) expect(scheduleTwinText(quoted, shell)).toBe(expected.text);
    }
    expect(scheduleTwinText(quoted, 'powershell')).toBe(
      `yantra schedule monthly-bills --cron '"0 9 25 * *"' -p '"note=it''s"'`,
    );
  });
});

describe('@no-llm Library › Schedules', () => {
  it('says the scheduler is running', async () => {
    await openSchedules();
    expect(screen.getByText(SCHEDULES_INTRO)).toBeDefined();
    const status = await screen.findByText('The scheduler is running');
    expect(status.closest('[data-part="scheduler"]')!.getAttribute('data-running')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  });

  it('says the scheduler is not running and offers Start', async () => {
    await openSchedules(host(false));
    expect(await screen.findByText('The scheduler is not running')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Start' })).toBeDefined();
  });

  it('draws the week with today first and the waiting fire linked to the Inbox', async () => {
    await openSchedules();
    const strip = document.querySelector<HTMLElement>('[data-part="week-strip"]')!;
    const days = within(strip)
      .getAllByRole('listitem')
      .filter((li) => li.dataset.today !== undefined);
    expect(days).toHaveLength(7);
    expect(days[0]!.dataset.today).toBe('true');
    const waiting = strip.querySelector<HTMLElement>('[data-state="waiting"]')!;
    expect(within(waiting).getByRole('link').getAttribute('href')).toBe('/inbox');
    expect(waiting.textContent).toContain('monthly-bills');
    expect(strip.querySelectorAll('[data-state="coming"]').length).toBeGreaterThanOrEqual(1);
  });

  it('draws an hourly schedule as one entry a day, on all seven days (REV-004)', async () => {
    const hourly = row({
      id: 'sch-sweep',
      workflowName: 'inbox-sweep',
      cronExpr: '0 * * * *',
      upcoming: Array.from({ length: 50 }, (_, index) => inHours(index + 1)),
      upcomingDays: Array.from({ length: 7 }, (_, index) => ({
        date: localDayKey(new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + index)),
        count: index === 0 ? 5 : 24,
      })),
    });
    await openSchedules(host(true, [...ROWS, hourly]));
    const strip = document.querySelector<HTMLElement>('[data-part="week-strip"]')!;
    const repeats = [...strip.querySelectorAll<HTMLElement>('[data-part="repeat"]')];
    expect(repeats).toHaveLength(7);
    expect(repeats[0]!.textContent).toBe('Every hour · 5×inbox-sweep, Coming up');
    expect(repeats[6]!.textContent).toContain('Every hour · 24×');
    // No per-hour rows: the hourly schedule appears only as its seven repeats.
    const sweeps = [...strip.querySelectorAll<HTMLElement>('[data-state]')].filter((entry) =>
      entry.textContent.includes('inbox-sweep'),
    );
    expect(sweeps).toHaveLength(7);
  });

  it('shows each row’s cadence, inputs, alerts, last and next', async () => {
    await openSchedules();
    const books = item('renew-library-books');
    expect(within(books).getByText('Weekly on Monday, 07:30')).toBeDefined();
    expect(within(books).getByText('30 7 * * 1')).toBeDefined();
    expect(books.querySelector('[data-part="inputs"]')!.textContent).toBe('days=7');
    expect(within(books).getByText('Write to a file')).toBeDefined();
    const price = item('price-watch-orbit');
    expect(price.querySelector('[data-part="inputs"]')!.textContent).toBe('none');
    expect(within(price).getByText('Desktop')).toBeDefined();
    expect(price.querySelector('[data-part="last"]')!.textContent).toContain('Not run yet');
    const bills = item('monthly-bills');
    expect(bills.querySelector('[data-part="last"]')!.textContent).toContain('Waiting for you');
    expect(within(bills).getByRole('link', { name: 'Answer in Inbox' })).toBeDefined();
    expect(within(price).queryByRole('link', { name: 'Answer in Inbox' })).toBeNull();
  });

  it('carries the twin on each row', async () => {
    await openSchedules();
    expect(item('renew-library-books').querySelector('[data-part="twin"]')!.textContent).toBe(
      "yantra schedule renew-library-books --cron '30 7 * * 1' -p days=7 --notify file",
    );
  });

  it('runs a schedule now with its params', async () => {
    const user = userEvent.setup();
    const rpc = host(true);
    const rendered = await openSchedules(rpc);
    await user.click(within(item('monthly-bills')).getByRole('button', { name: 'Run now' }));
    await waitFor(() => {
      expect(rpc.paramsOf('command.invoke')).toHaveLength(1);
    });
    const invocation = rpc.paramsOf('command.invoke')[0]!.invocation as CommandInvocation;
    expect(invocation.path).toEqual(['run']);
    expect(invocation.argv).toContain('monthly-bills');
    expect(invocation.argv.join(' ')).toContain('account=checking');
    await waitFor(() => {
      expect(rendered.router.state.location.pathname).toBe(
        `/mission/invocations/${invocation.invocation_id}`,
      );
    });
  });

  it('opens Edit filled in from the schedule', async () => {
    const user = userEvent.setup();
    await openSchedules();
    await user.click(within(item('renew-library-books')).getByRole('button', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Edit schedule: renew-library-books',
    });
    expect(within(dialog).getByDisplayValue('renew-library-books')).toBeDefined();
    expect(within(dialog).getByDisplayValue('30 7 * * 1')).toBeDefined();
    expect(dialog.textContent).toContain('--notify file');
    expect(dialog.textContent).toContain('days=7');
  });

  it('asks before Unschedule removes a schedule', async () => {
    const user = userEvent.setup();
    const rpc = host(true);
    await openSchedules(rpc);
    await user.click(within(item('price-watch-orbit')).getByRole('button', { name: 'Unschedule' }));
    const dialog = await screen.findByRole('dialog', { name: 'Unschedule price-watch-orbit' });
    expect(within(dialog).getByDisplayValue('sch-price')).toBeDefined();
    const submit = within(dialog)
      .getAllByRole('button')
      .find((button) => button.getAttribute('type') === 'submit')!;
    await user.click(submit);
    expect(await screen.findByRole('alertdialog')).toBeDefined();
    expect(rpc.paramsOf('command.invoke')).toHaveLength(0);
  });

  it('says so when nothing is scheduled', async () => {
    await renderAt('/schedules', host(true, []));
    expect(
      await screen.findByText(
        'Nothing is scheduled yet. Schedule a saved workflow to run it on its own.',
      ),
    ).toBeDefined();
  });

  it('has no axe violations', async () => {
    const rendered = await openSchedules();
    await expectNoAxeViolations(rendered.container);
  });
});
