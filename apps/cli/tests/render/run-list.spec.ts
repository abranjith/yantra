import { Writable } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { JSONRenderer } from '../../src/render/json.js';
import { TerminalRenderer } from '../../src/render/terminal.js';
import type { ConnectorRenderOpts, ListItem } from '../../src/render/types.js';

function capture(): { readonly opts: ConnectorRenderOpts; readonly value: () => string } {
  let data = '';
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      data += String(chunk);
      callback();
    },
  });
  return {
    opts: { json: false, debug: false, noColor: true, stream, errStream: stream },
    value: () => data,
  };
}

const PARTIAL_RUN: ListItem = {
  kind: 'run',
  runId: '20261015T120000Z-do-0000aaaa',
  workflowName: 'fill the test form',
  status: 'succeeded',
  startedAt: '2026-10-15T12:00:00.000Z',
  durationMs: 784000,
  taskOutcome: 'partial',
  outcomeReason: 'Step 3 left a requirement unmet.',
};
const DONE_RUN: ListItem = {
  kind: 'run',
  runId: '20261014T023539Z-do-7039cbaa',
  workflowName: 'fill the form',
  status: 'succeeded',
  startedAt: '2026-10-14T02:35:39.000Z',
  durationMs: 784000,
  taskOutcome: 'fulfilled',
  outcomeReason: null,
};
const RUNNING_RUN: ListItem = {
  kind: 'run',
  runId: '20261016T000000Z-run-0000bbbb',
  workflowName: 'monthly-bills',
  status: 'running',
  startedAt: '2026-10-16T00:00:00.000Z',
  durationMs: null,
};

describe('@no-llm run listings show one outcome word and why', () => {
  it('shows the outcome word, and the reason when the run did not simply finish', () => {
    const out = capture();
    new TerminalRenderer().renderList([PARTIAL_RUN, DONE_RUN], out.opts);
    const line = (id: string, word: string, workflow: string): string =>
      `${id.padEnd(48)}  ${word.padEnd(10)}  ${'784000ms'.padStart(8)}  workflow=${workflow}`;
    expect(out.value()).toBe(
      `${line(PARTIAL_RUN.runId, 'Partial', 'fill the test form')}  — Step 3 left a requirement unmet.\n` +
        `${line(DONE_RUN.runId, 'Done', 'fill the form')}\n`,
    );
  });

  it('shows a run in progress by its status word', () => {
    const out = capture();
    new TerminalRenderer().renderList([RUNNING_RUN], out.opts);
    expect(out.value()).toContain(`${'running'.padEnd(10)}`);
    // No reason line: the row ends at the workflow name.
    expect(out.value().endsWith('workflow=monthly-bills\n')).toBe(true);
  });

  it('carries taskOutcome and outcomeReason in JSON', () => {
    const out = capture();
    new JSONRenderer().renderList([PARTIAL_RUN, DONE_RUN], { ...out.opts, json: true });
    const parsed = JSON.parse(out.value()) as { items: Record<string, unknown>[] };
    expect(parsed.items[0]).toMatchObject({
      taskOutcome: 'partial',
      outcomeReason: 'Step 3 left a requirement unmet.',
    });
    expect(parsed.items[1]).toMatchObject({ taskOutcome: 'fulfilled', outcomeReason: null });
  });
});
