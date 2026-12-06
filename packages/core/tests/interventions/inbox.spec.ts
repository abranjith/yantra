/**
 * The Inbox read model (FEAT-068; FEAT-073 TASK-008): a decided consent is
 * listed once, under Earlier; queued items needing review or with an
 * unknown start wait in the Inbox; the count is Now plus Waiting.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Intervention, InvocationRecord, type ConfirmationRequest } from '@yantra/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildInbox, inboxItemWaits } from '../../src/interventions/inbox.js';

const CWD = process.platform === 'win32' ? 'C:\\work' : '/work';
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'yantra-inbox-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function ulid(n: number): string {
  return `01J0000000000000000000${String(n).padStart(4, '0')}`;
}

function request(runId: string, id: string): ConfirmationRequest {
  return {
    confirmation_id: id,
    run_id: runId,
    step_id: 'step-1',
    action_kind: 'click',
    host: 'shop.example',
    description: 'Place the order?',
    expected_cost: null,
    consequence: 'irreversible',
    requested_at: '2026-12-01T10:00:00.000Z',
    timeout_ms: null,
  };
}

function consent(runId: string, n: number, raisedAt = '2026-12-01T10:00:00.000Z'): Intervention {
  return Intervention.parse({
    intervention_id: ulid(n),
    run_id: runId,
    kind: 'consent',
    state: 'pending',
    raised_at: raisedAt,
    request: request(runId, ulid(n)),
    attended_deadline_at: null,
    deadline_basis: 'none',
    unattended_ceiling_ms: 900_000,
    unattended_accrued_ms: 0,
    recovery: 'resume',
  });
}

function resolved(n: number, decision: 'granted' | 'denied' | 'timed_out'): unknown {
  return {
    entry: 'resolved',
    intervention_id: ulid(n),
    decision: {
      confirmation_id: ulid(n),
      decision,
      decided_at: '2026-12-01T10:01:00.000Z',
      decided_by: decision === 'timed_out' ? 'timeout' : 'user_app',
    },
    reason: decision === 'timed_out' ? 'request_timeout' : 'answered',
    waited_ms: 60_000,
    unattended_accrued_ms: 0,
  };
}

function run(runId: string, lines: readonly unknown[]): string {
  const dir = join(root, runId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'interventions.jsonl'),
    lines.map((line) => JSON.stringify(line)).join('\n') + '\n',
  );
  return dir;
}

function invocation(
  n: number,
  state: 'queued' | 'needs_review' | 'start_unknown' | 'running',
): InvocationRecord {
  const id = `01JD2X7Q8R9S0T1V2W3X${String(n).padStart(6, '0')}`;
  return InvocationRecord.parse({
    schema_version: 1,
    invocation_id: id,
    invocation: { invocation_id: id, path: ['research'], argv: ['bike racks'], cwd: CWD },
    execution_class: 'run',
    state,
    queued_at: '2026-12-01T09:00:00.000Z',
    updated_at: '2026-12-01T09:30:00.000Z',
    displayed_effective: { settings: [], content: [] },
    run_id: null,
    worker: null,
    review:
      state === 'needs_review'
        ? {
            detected_at: '2026-12-01T09:20:00.000Z',
            differences: [{ key: 'depth', submitted: 3, current: 2, pinnable: true }],
          }
        : null,
    result: null,
  });
}

describe('@no-llm buildInbox', () => {
  it('lists a decided consent once, as decided, and never again as pending', async () => {
    const dirs = [
      run('run-a', [
        { entry: 'raised', intervention: consent('run-a', 1) },
        resolved(1, 'granted'),
      ]),
      run('run-b', [{ entry: 'raised', intervention: consent('run-b', 2) }, resolved(2, 'denied')]),
      run('run-c', [
        { entry: 'raised', intervention: consent('run-c', 3) },
        resolved(3, 'timed_out'),
      ]),
    ];

    const page = await buildInbox({ runDirs: dirs, dismissals: [] });

    expect(page.items.map((item) => [item.kind, item.title, item.intervention?.state])).toEqual(
      expect.arrayContaining([
        ['expired', 'Confirmation approved', 'granted'],
        ['expired', 'Confirmation denied', 'denied'],
        ['expired', 'Confirmation expired', 'timed_out'],
      ]),
    );
    expect(page.items).toHaveLength(3);
    expect(page.count).toBe(0);
  });

  it('counts Now plus Waiting, not Earlier', async () => {
    const dirs = [
      run('run-a', [
        { entry: 'raised', intervention: consent('run-a', 1) },
        { entry: 'raised', intervention: consent('run-a', 2) },
        resolved(2, 'denied'),
      ]),
    ];

    const page = await buildInbox({
      runDirs: dirs,
      dismissals: [],
      invocations: [invocation(1, 'needs_review'), invocation(2, 'start_unknown')],
    });

    expect(page.items.map((item) => item.kind)).toEqual([
      'consent_parked',
      'start_unknown',
      'needs_review',
      'expired',
    ]);
    expect(page.count).toBe(3);
    expect(page.items.filter(inboxItemWaits)).toHaveLength(3);
  });

  it('turns only queued items in review or with an unknown start into items', async () => {
    const page = await buildInbox({
      runDirs: [],
      dismissals: [],
      invocations: [
        invocation(1, 'queued'),
        invocation(2, 'needs_review'),
        invocation(3, 'start_unknown'),
        invocation(4, 'running'),
      ],
    });

    // Newest first: the review was detected at 09:20, the unknown start updated at 09:30.
    expect(page.items.map((item) => [item.kind, item.title, item.dismissible])).toEqual([
      ['start_unknown', 'Unclear whether research started', false],
      ['needs_review', 'Settings changed before research started', false],
    ]);
    expect(page.items[1]!.invocation_id).toBe('01JD2X7Q8R9S0T1V2W3X000002');
    expect(page.items[1]!.raised_at).toBe('2026-12-01T09:20:00.000Z');
  });

  it('hides dismissed decided items but never a pending consent', async () => {
    const dirs = [
      run('run-a', [
        { entry: 'raised', intervention: consent('run-a', 1) },
        resolved(1, 'denied'),
        { entry: 'raised', intervention: consent('run-a', 2) },
      ]),
    ];

    const page = await buildInbox({
      runDirs: dirs,
      dismissals: [`intervention:${ulid(1)}`, `intervention:${ulid(2)}`],
    });

    expect(page.items.map((item) => item.item_id)).toEqual([`intervention:${ulid(2)}`]);
  });
});
