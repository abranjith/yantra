// @no-llm
/**
 * `invokeAndFollow` (fix app-ui-defects): a form's Run follows its command to
 * an end it can report, whichever host notice says so first.
 */

import type { CommandInvocation, InvocationState } from '@yantra/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  RESULT_GRACE_MS,
  failureWords,
  invokeAndFollow,
  outcomeOfState,
} from '../../src/generated/follow-invocation.js';
import { FakeRpc } from '../support/fake-rpc.js';

const ID = 'inv_follow_0000000001';

const INVOCATION: CommandInvocation = {
  invocation_id: ID,
  path: ['model', 'add'],
  argv: ['local-llama', '--provider', 'ollama'],
  cwd: '/',
};

function summary(state: InvocationState, extra: Record<string, unknown> = {}) {
  return {
    invocation_id: ID,
    state,
    execution_class: 'mutate',
    path: ['model', 'add'],
    run_id: null,
    queued_at: '2026-12-08T10:00:00.000Z',
    review: null,
    result: null,
    ...extra,
  };
}

function finished(exitCode: number) {
  return summary('finished', {
    result: { exit_code: exitCode, finished_at: '2026-12-08T10:00:01.000Z' },
  });
}

/** Lets the invoke reply and the listeners settle. */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

afterEach(() => {
  vi.useRealTimers();
});

describe('@no-llm invokeAndFollow', () => {
  it('sends the invocation as given, with an empty drift baseline', async () => {
    const rpc = new FakeRpc().answer('command.invoke', summary('spawning'));
    void invokeAndFollow(rpc, INVOCATION);
    await flush();

    expect(rpc.paramsOf('command.invoke')).toEqual([
      { invocation: INVOCATION, displayed_effective: { settings: [], content: [] } },
    ]);
  });

  it('succeeds on a zero-exit result notice', async () => {
    const rpc = new FakeRpc().answer('command.invoke', summary('running'));
    const outcome = invokeAndFollow(rpc, INVOCATION);
    await flush();

    rpc.notify('invocation.result', {
      invocation_id: ID,
      outcome: { type: 'result', exit_code: 0, envelope: null, text: 'Added.' },
    });

    await expect(outcome).resolves.toEqual({ kind: 'succeeded' });
  });

  it('fails with the command’s own words on an error result', async () => {
    const rpc = new FakeRpc().answer('command.invoke', summary('running'));
    const outcome = invokeAndFollow(rpc, INVOCATION);
    await flush();

    rpc.notify('invocation.result', {
      invocation_id: ID,
      outcome: {
        type: 'error',
        exit_code: 1,
        code: 'MODEL_EXISTS',
        message: 'A model named local-llama already exists.',
        remediation: 'Pick another name.',
      },
    });

    await expect(outcome).resolves.toEqual({
      kind: 'failed',
      problem: 'A model named local-llama already exists. Pick another name.',
    });
  });

  it('hears a result that arrives before the invoke reply', async () => {
    const rpc = new FakeRpc().answer('command.invoke', () => {
      // A quick command can finish while the invoke is still being answered.
      rpc.notify('invocation.result', {
        invocation_id: ID,
        outcome: { type: 'result', exit_code: 0, envelope: null, text: null },
      });
      return summary('finished');
    });

    await expect(invokeAndFollow(rpc, INVOCATION)).resolves.toEqual({ kind: 'succeeded' });
  });

  it('ignores notices about other invocations', async () => {
    const rpc = new FakeRpc().answer('command.invoke', summary('running'));
    let settled = false;
    const outcome = invokeAndFollow(rpc, INVOCATION).then((value) => {
      settled = true;
      return value;
    });
    await flush();

    rpc.notify('invocation.result', {
      invocation_id: 'inv_someone_else_0001',
      outcome: { type: 'result', exit_code: 2, envelope: null, text: 'boom' },
    });
    rpc.notify('invocation.changed', { ...finished(2), invocation_id: 'inv_someone_else_0001' });
    await flush();
    expect(settled).toBe(false);

    rpc.notify('invocation.result', {
      invocation_id: ID,
      outcome: { type: 'result', exit_code: 0, envelope: null, text: null },
    });
    await expect(outcome).resolves.toEqual({ kind: 'succeeded' });
  });

  it('falls back to the exit code when the result notice never comes', async () => {
    vi.useFakeTimers();
    const rpc = new FakeRpc().answer('command.invoke', summary('running'));
    const outcome = invokeAndFollow(rpc, INVOCATION);
    await flush();

    rpc.notify('invocation.changed', finished(2));
    await vi.advanceTimersByTimeAsync(RESULT_GRACE_MS);

    await expect(outcome).resolves.toEqual({
      kind: 'failed',
      problem: 'It stopped with exit code 2.',
    });
  });

  it('prefers the result notice’s words over the fallback when both come', async () => {
    vi.useFakeTimers();
    const rpc = new FakeRpc().answer('command.invoke', summary('running'));
    const outcome = invokeAndFollow(rpc, INVOCATION);
    await flush();

    rpc.notify('invocation.changed', finished(3));
    rpc.notify('invocation.result', {
      invocation_id: ID,
      outcome: { type: 'result', exit_code: 3, envelope: null, text: 'No browser found.' },
    });
    await vi.advanceTimersByTimeAsync(RESULT_GRACE_MS);

    await expect(outcome).resolves.toEqual({ kind: 'failed', problem: 'No browser found.' });
  });

  it('fails with the host’s message when the invoke is refused', async () => {
    const rpc = new FakeRpc().answer('command.invoke', () => {
      throw new Error('The host refused this command.');
    });

    await expect(invokeAndFollow(rpc, INVOCATION)).resolves.toEqual({
      kind: 'failed',
      problem: 'The host refused this command.',
    });
  });

  it('reports each state on the way and stops listening once it ends', async () => {
    const rpc = new FakeRpc().answer('command.invoke', summary('queued', { position: 2 }));
    const states: InvocationState[] = [];
    const outcome = invokeAndFollow(rpc, INVOCATION, { onState: (state) => states.push(state) });
    await flush();

    rpc.notify('invocation.changed', summary('running'));
    rpc.notify('invocation.result', {
      invocation_id: ID,
      outcome: { type: 'result', exit_code: 0, envelope: null, text: null },
    });
    await outcome;
    rpc.notify('invocation.changed', summary('discarded'));

    expect(states).toEqual(['queued', 'running']);
  });

  it.each<[InvocationState, string]>([
    ['never_started', 'failed'],
    ['discarded', 'failed'],
    ['needs_review', 'held'],
    ['start_unknown', 'held'],
  ])('ends on %s without a result as %s', async (state, kind) => {
    const rpc = new FakeRpc().answer('command.invoke', summary('spawning'));
    const outcome = invokeAndFollow(rpc, INVOCATION);
    await flush();

    rpc.notify('invocation.changed', summary(state));

    expect((await outcome).kind).toBe(kind);
  });
});

describe('@no-llm outcomeOfState', () => {
  it.each<InvocationState>(['queued', 'reserved', 'spawning', 'claimed', 'running', 'finished'])(
    'keeps following while %s',
    (state) => {
      expect(outcomeOfState(state)).toBeNull();
    },
  );
});

describe('@no-llm failureWords', () => {
  it('joins an error’s message and remediation, skipping a missing remediation', () => {
    expect(
      failureWords({
        type: 'error',
        exit_code: 3,
        code: 'X',
        message: 'No browser.',
        remediation: null,
      }),
    ).toBe('No browser.');
  });

  it('uses the printed text of a failed result, or its exit code when it printed nothing', () => {
    expect(
      failureWords({ type: 'result', exit_code: 1, envelope: null, text: ' Bad value. ' }),
    ).toBe('Bad value.');
    expect(failureWords({ type: 'result', exit_code: 1, envelope: null, text: null })).toBe(
      'It stopped with exit code 1.',
    );
  });
});
