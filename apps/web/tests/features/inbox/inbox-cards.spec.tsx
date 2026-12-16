/**
 * The Inbox laid out as Interface Study 02 `Inbox` draws it (FEAT-073
 * TASK-008): sections, each card's fields and actions, the approve rule on
 * screen, the settings diff, answers added to the goal, Earlier, and the
 * badge count.
 */

import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type {
  ConfirmationRequest,
  InboxItem,
  InvocationSummary,
  RunRecoveryAssessment,
} from '@yantra/protocol';
import { describe, expect, it } from 'vitest';

import {
  goalWithAnswers,
  inboxSections,
  waitingCount,
} from '../../../src/features/inbox/inbox-model.js';
import { INPUT_SENTENCE, START_UNKNOWN_SENTENCE } from '../../../src/features/inbox/InboxCards.js';
import { PARKED_SENTENCE } from '../../../src/features/interventions/ConsentCard.js';
import { expectNoAxeViolations } from '../../support/axe.js';
import { FakeRpc, renderAt } from '../../support/fake-rpc.js';

const HOME = process.platform === 'win32' ? 'C:\\Users\\u' : '/home/u';
const RAISED = '2026-12-01T10:00:00.000Z';
const INVOCATION = '01JD2X7Q8R9S0T1V2W3X000001';
const UNKNOWN = '01JD2X7Q8R9S0T1V2W3X000002';

function ulid(n: number): string {
  return `01J0000000000000000000${String(n).padStart(4, '0')}`;
}

function request(
  n: number,
  consequence: ConfirmationRequest['consequence'],
  overrides: Partial<ConfirmationRequest> = {},
): ConfirmationRequest {
  return {
    confirmation_id: ulid(n),
    run_id: `run-${String(n)}`,
    step_id: 'step-4',
    action_kind: 'click',
    host: 'checkout.example',
    description: `Question ${String(n)}?`,
    expected_cost: null,
    consequence,
    requested_at: RAISED,
    timeout_ms: null,
    ...overrides,
  };
}

function consent(
  n: number,
  kind: 'consent_live' | 'consent_parked' | 'expired',
  consequence: ConfirmationRequest['consequence'],
  state: 'pending' | 'granted' | 'denied' | 'timed_out' = 'pending',
  overrides: Partial<ConfirmationRequest> = {},
): InboxItem {
  return {
    item_id: `intervention:${ulid(n)}`,
    kind,
    run_id: `run-${String(n)}`,
    invocation_id: null,
    title: kind === 'expired' ? 'Confirmation denied' : 'Confirm click on checkout.example',
    raised_at: RAISED,
    intervention: {
      intervention_id: ulid(n),
      run_id: `run-${String(n)}`,
      kind: 'consent',
      state,
      raised_at: RAISED,
      request: request(n, consequence, overrides),
      attended_deadline_at: kind === 'consent_live' ? '2099-12-01T10:30:00.000Z' : null,
      deadline_basis: kind === 'consent_live' ? 'request_timeout' : 'none',
      unattended_ceiling_ms: 900_000,
      unattended_accrued_ms: 0,
      recovery: 'resume',
    },
    recovery: kind === 'expired' ? 'run_again' : 'resume',
    dismissible: kind === 'expired',
  };
}

function informational(n: number, kind: 'handoff' | 'input'): InboxItem {
  return {
    item_id: `intervention:${ulid(n)}`,
    kind,
    run_id: `run-${String(n)}`,
    invocation_id: null,
    title: kind === 'handoff' ? 'Run needs your attention' : 'Run needs more input',
    raised_at: RAISED,
    intervention: {
      intervention_id: ulid(n),
      run_id: `run-${String(n)}`,
      kind,
      state: 'recorded',
      raised_at: RAISED,
      ...(kind === 'handoff'
        ? {
            handoff: {
              blocker: 'The booking page asks you to sign in.',
              safest_next_action: 'sign in, then resume.',
            },
          }
        : {
            missing: [
              { label: 'Frame size', reason: 'The question did not say.' },
              { label: 'Wheel size', reason: null },
            ],
          }),
      recovery: kind === 'handoff' ? 'resume' : 'run_again',
    },
    recovery: kind === 'handoff' ? 'resume' : 'run_again_with_input',
    dismissible: true,
  };
}

function queued(id: string, kind: 'needs_review' | 'start_unknown'): InboxItem {
  return {
    item_id: `invocation:${id}`,
    kind,
    run_id: null,
    invocation_id: id,
    title: kind === 'needs_review' ? 'Settings changed before research started' : 'Unclear',
    raised_at: RAISED,
    intervention: null,
    recovery: 'none',
    dismissible: false,
  };
}

function summary(id: string): InvocationSummary {
  return {
    invocation_id: id,
    state: 'needs_review',
    execution_class: 'run',
    path: ['research'],
    invocation: {
      invocation_id: id,
      path: ['research'],
      argv: ['Best rear racks', '--length', 'long'],
      cwd: HOME,
    },
    run_id: null,
    queued_at: RAISED,
    review: {
      detected_at: RAISED,
      differences: [
        { key: 'length', submitted: 'long', current: 'medium', pinnable: true },
        { key: 'depth', submitted: 2, current: 2, pinnable: true },
      ],
    },
    result: null,
  };
}

function recovery(runId: string): RunRecoveryAssessment {
  return {
    run_id: runId,
    resume: { available: true, requires_consent: false },
    run_again: {
      prior: 'receipt',
      path: ['ask'],
      argv: ['Which rear rack fits my bike?'],
      pinned_argv: ['Which rear rack fits my bike?'],
      cwd: HOME,
      effects: 'none',
      effect_reasons: [],
      notices: [],
    },
  };
}

const ITEMS: InboxItem[] = [
  consent(1, 'consent_live', 'irreversible', 'pending', {
    expected_cost: { amount: 2349, currency: 'USD' },
  }),
  consent(2, 'consent_parked', 'reversible'),
  consent(3, 'consent_parked', 'irreversible'),
  queued(INVOCATION, 'needs_review'),
  informational(4, 'input'),
  informational(5, 'handoff'),
  queued(UNKNOWN, 'start_unknown'),
  consent(6, 'expired', 'reversible', 'denied'),
  consent(7, 'expired', 'reversible', 'timed_out'),
];

function host(items: readonly InboxItem[] = ITEMS): FakeRpc {
  return new FakeRpc()
    .answer('inbox.list', { items, nextCursor: null, count: waitingCount(items) })
    .answer('inbox.count', { count: waitingCount(items) })
    .answer('queue.list', {
      items: [summary(INVOCATION), { ...summary(UNKNOWN), state: 'start_unknown', review: null }],
    })
    .answer('queue.resolve_review', {})
    .answer('queue.start', {})
    .answer('queue.discard', {})
    .answer('read.mission_context', { home: HOME, platform: process.platform })
    .answer('read.run_recovery', (params) => recovery(params.run_id as string))
    .answer('read.template.list', { schema: null, value: { items: [] }, next_cursor: null })
    .answer('read.provider_readiness', { ready: true, provider: 'anthropic', model: 'm' })
    .answer('intervention.answer', (params) => ({
      status: 'accepted',
      decision: {
        confirmation_id: params.intervention_id,
        decision: params.decision,
        decided_at: RAISED,
        decided_by: 'user_app',
      },
    }))
    .answer('command.invoke', (params) => ({
      invocation_id: (params.invocation as { invocation_id: string }).invocation_id,
      state: 'queued',
      execution_class: 'run',
      path: (params.invocation as { path: string[] }).path,
      run_id: null,
      queued_at: RAISED,
      review: null,
      result: null,
    }))
    .answer('read.invocation', (params) => ({
      invocation_id: params.invocation_id,
      state: 'queued',
      execution_class: 'run',
      path: ['ask'],
      position: 1,
      run_id: null,
      queued_at: RAISED,
      review: null,
      result: null,
    }));
}

function card(itemId: string): HTMLElement {
  return document.querySelector<HTMLElement>(`article[data-item="${itemId}"]`)!;
}

async function openInbox(rpc = host()) {
  const rendered = await renderAt('/inbox', rpc);
  await screen.findByRole('heading', { name: 'Needs you now' });
  return rendered;
}

describe('@no-llm Inbox sections', () => {
  it('splits items into Now, Waiting and Earlier and counts Now plus Waiting', () => {
    const sections = inboxSections(ITEMS);
    expect(sections.now.map((item) => item.kind)).toEqual(['consent_live']);
    expect(sections.waiting).toHaveLength(6);
    expect(sections.earlier.map((item) => item.intervention?.state)).toEqual([
      'denied',
      'timed_out',
    ]);
    expect(waitingCount(ITEMS)).toBe(7);
  });

  it('shows the three sections, and expired items only under Earlier', async () => {
    await openInbox();

    expect(screen.getByRole('heading', { name: 'Waiting for you' })).toBeDefined();
    const earlier = screen.getByRole('region', { name: 'Earlier' });
    expect(within(earlier).getByText('Denied')).toBeDefined();
    expect(within(earlier).getByText('Timed out')).toBeDefined();
    expect(within(earlier).getByText(/Question 6\?/u)).toBeDefined();
    expect(document.querySelector(`article[data-item="intervention:${ulid(6)}"]`)).toBeNull();
    expect(screen.getByText('7 waiting')).toBeDefined();
  });
});

describe('@no-llm consent cards', () => {
  it('frames the live consent in Rani with its facts, wait and deny default', async () => {
    await openInbox();
    const live = card(`intervention:${ulid(1)}`);

    expect(live.className).toContain('border-signal-needs-you');
    expect(card(`intervention:${ulid(2)}`).className).not.toContain('border-signal-needs-you');
    expect(within(live).getByText('Consent · live run')).toBeDefined();
    const facts = live.querySelector('[data-part="consent-facts"]')!;
    expect([...facts.querySelectorAll('dt')].map((term) => term.textContent)).toEqual([
      'Action',
      'Site',
      'Effect',
      'Amount',
    ]);
    expect(within(facts as HTMLElement).getByText('Can’t be undone')).toBeDefined();
    expect(within(facts as HTMLElement).getByText('$2,349.00')).toBeDefined();
    const meta = live.querySelector('[data-volatile]')!;
    expect(meta.textContent).toMatch(/^waiting .* · answer by /u);
    expect(live.textContent).toContain('Deny is the default: if nobody answers by');
    expect(within(live).getByRole('button', { name: 'Hold to confirm' })).toBeDefined();
  });

  it('gives a reversible parked consent a button and an irreversible one a hold', async () => {
    await openInbox();
    const reversible = card(`intervention:${ulid(2)}`);
    const irreversible = card(`intervention:${ulid(3)}`);

    expect(within(reversible).getByText('Paused schedule')).toBeDefined();
    expect(within(reversible).getByRole('button', { name: 'Approve and resume' })).toBeDefined();
    expect(within(reversible).queryByRole('button', { name: 'Hold to confirm' })).toBeNull();
    expect(reversible.textContent).toContain(PARKED_SENTENCE);
    expect(within(reversible).getByText(/Step step-4 · click on checkout\.example/u)).toBeDefined();

    expect(within(irreversible).getByRole('button', { name: 'Hold to confirm' })).toBeDefined();
    expect(
      within(irreversible).getByRole('button', { name: 'Confirm without holding…' }),
    ).toBeDefined();
    expect(within(irreversible).queryByRole('button', { name: 'Approve and resume' })).toBeNull();
  });

  it('approves a reversible parked consent with one press', async () => {
    const rpc = host();
    await openInbox(rpc);

    await userEvent.click(
      within(card(`intervention:${ulid(2)}`)).getByRole('button', { name: 'Approve and resume' }),
    );

    await waitFor(() => {
      expect(rpc.paramsOf('intervention.answer')).toEqual([
        { run_id: 'run-2', intervention_id: ulid(2), decision: 'granted' },
      ]);
    });
  });

  it('approves an irreversible one only through the untimed review', async () => {
    const rpc = host();
    await openInbox(rpc);
    const irreversible = card(`intervention:${ulid(3)}`);

    await userEvent.click(
      within(irreversible).getByRole('button', { name: 'Confirm without holding…' }),
    );
    const review = within(irreversible).getByRole('group', { name: 'Review approval' });
    expect(document.activeElement?.textContent).toBe('Deny');
    expect(rpc.paramsOf('intervention.answer')).toHaveLength(0);
    await userEvent.click(within(review).getByRole('button', { name: 'Approve' }));

    await waitFor(() => {
      expect(rpc.paramsOf('intervention.answer')[0]).toMatchObject({ decision: 'granted' });
    });
  });
});

describe('@no-llm the other cards', () => {
  it('shows only the settings that really changed, with the three choices', async () => {
    const rpc = host();
    await openInbox(rpc);
    const review = card(`invocation:${INVOCATION}`);

    const table = await within(review).findByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((row) => row.textContent)).toEqual(['lengthlongmedium']);
    expect(within(review).getByText('Best rear racks')).toBeDefined();

    await userEvent.click(
      within(review).getByRole('button', { name: 'Start with current settings' }),
    );
    expect(
      within(review).getByRole('button', { name: 'Start with the settings I submitted' }),
    ).toBeDefined();
    expect(within(review).getByRole('button', { name: 'Discard' })).toBeDefined();
    await waitFor(() => {
      expect(rpc.paramsOf('queue.resolve_review')).toEqual([
        { invocation_id: INVOCATION, choice: 'current' },
      ]);
    });
  });

  it('runs again with the answers added to the goal as plain text', async () => {
    const rpc = host();
    await openInbox(rpc);
    const input = card(`intervention:${ulid(4)}`);
    expect(input.textContent).toContain(INPUT_SENTENCE);

    await userEvent.type(within(input).getByRole('textbox', { name: 'Frame size' }), 'M');
    await userEvent.type(within(input).getByRole('textbox', { name: 'Wheel size' }), '700c');
    await userEvent.click(within(input).getByRole('button', { name: 'Run again with these' }));

    await waitFor(() => {
      expect(rpc.paramsOf('command.invoke')).toHaveLength(1);
    });
    const invocation = rpc.paramsOf('command.invoke')[0]!.invocation as {
      path: string[];
      argv: string[];
    };
    expect(invocation.path).toEqual(['ask']);
    expect(invocation.argv[0]).toBe(
      'Which rear rack fits my bike?\n\nFrame size: M\nWheel size: 700c',
    );
  });

  it('shows a handoff’s blocker, safest next step, Open result and Resume', async () => {
    await openInbox();
    const handoff = card(`intervention:${ulid(5)}`);

    expect(
      within(handoff).getByRole('heading', { name: 'The booking page asks you to sign in.' }),
    ).toBeDefined();
    expect(within(handoff).getByText('Safest next step: sign in, then resume.')).toBeDefined();
    expect(within(handoff).getByRole('link', { name: 'Open result' }).getAttribute('href')).toBe(
      '/runs/run-5',
    );
    expect(await within(handoff).findByRole('button', { name: 'Resume' })).toBeDefined();
  });

  it('warns that an unclear start may repeat, and starts only when asked', async () => {
    const rpc = host();
    await openInbox(rpc);
    const unknown = card(`invocation:${UNKNOWN}`);

    expect(unknown.textContent).toContain(START_UNKNOWN_SENTENCE);
    expect(rpc.paramsOf('queue.start')).toHaveLength(0);
    await userEvent.click(within(unknown).getByRole('button', { name: 'Start anyway' }));

    await waitFor(() => {
      expect(rpc.paramsOf('queue.start')).toEqual([
        { invocation_id: UNKNOWN, acknowledge_duplicate_risk: true },
      ]);
    });
  });

  it('every card has a Rani dot eyebrow naming its kind', async () => {
    await openInbox();
    const words = [...document.querySelectorAll('article')].map(
      (article) => article.querySelector('.type-label')?.textContent,
    );
    expect(words).toEqual([
      'Consent · live run',
      'Paused schedule',
      'Paused schedule',
      'Settings changed',
      'Missing information',
      'Run needs you',
      'Unclear start',
    ]);
  });

  it('has no axe violations', async () => {
    const { container } = await openInbox();
    await screen.findAllByRole('table');

    await expectNoAxeViolations(container);
  });
});

describe('@no-llm goalWithAnswers', () => {
  it('adds one line per answer after a blank line, leaving out empty answers', () => {
    expect(
      goalWithAnswers('Which rack? ', [
        { label: 'Frame size', value: ' M ' },
        { label: 'Wheel size', value: '' },
      ]),
    ).toBe('Which rack?\n\nFrame size: M');
    expect(goalWithAnswers('Which rack?', [{ label: 'Frame', value: '  ' }])).toBe('Which rack?');
  });
});
