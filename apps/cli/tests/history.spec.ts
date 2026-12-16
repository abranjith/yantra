// @no-llm
/**
 * Every run the CLI owns reaches the history index when it ends, whatever its
 * outcome: the Ledger and `yantra list` read finished runs from the index only.
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  RunOwnershipSession,
  resetPathCache,
  runsRoot,
  setRunFinishedHook,
  type RunChannelEndpoint,
} from '@yantra/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installRunHistoryRecording, openHistory } from '../src/history.js';

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'yantra-history-hook-'));
  vi.stubEnv('YANTRA_HOME', home);
  resetPathCache();
});

afterEach(async () => {
  setRunFinishedHook(null);
  vi.unstubAllEnvs();
  resetPathCache();
  await rm(home, { recursive: true, force: true });
});

const SOCKET = { kind: 'pipe', address: `\\\\.\\pipe\\yantra-${'cd'.repeat(16)}` } as const;

/** Owns a run directory, writes its terminal manifest, then ends ownership. */
async function finishRun(runId: string, manifest: Record<string, unknown>): Promise<void> {
  const runDir = join(runsRoot(), runId);
  await mkdir(runDir, { recursive: true });
  const session = await RunOwnershipSession.open({
    runDir,
    runId,
    origin: 'terminal',
    executionClass: 'run',
    command: ['research'],
    startChannel: () => {
      const endpoint: RunChannelEndpoint = { address: SOCKET, close: () => Promise.resolve() };
      return Promise.resolve(endpoint);
    },
  });
  await writeFile(join(runDir, 'manifest.json'), JSON.stringify(manifest));
  await session.finish();
}

async function rows(): Promise<[string, string | null, string | null | undefined][]> {
  const history = await openHistory();
  if (history === null) throw new Error('index unavailable');
  try {
    const listed = await history.store.list();
    if (!listed.isOk) throw listed.error;
    return listed.value.map((row) => [row.runId, row.taskOutcome, row.outcomeReason]);
  } finally {
    history.close();
  }
}

describe('installRunHistoryRecording', () => {
  it('records a run that failed, with why, when its ownership ends', async () => {
    installRunHistoryRecording();

    await finishRun('20261201T000000Z-research-0000abcd', {
      task_id: 't',
      type: 'research',
      topic: 'grinders',
      started_at: '2026-12-01T00:00:00.000Z',
      finished_at: '2026-12-01T00:00:09.000Z',
      status: 'failed',
      failure_class: 'network_error',
      failure_reason: 'getaddrinfo ENOTFOUND search.example.test',
    });

    expect(await rows()).toEqual([
      [
        '20261201T000000Z-research-0000abcd',
        'failed',
        'getaddrinfo ENOTFOUND search.example.test.',
      ],
    ]);
  });

  it('records a workflow run that handed off', async () => {
    installRunHistoryRecording();

    await finishRun('20261201T000100Z-bills-0000abcd', {
      runId: '20261201T000100Z-bills-0000abcd',
      workflowName: 'bills',
      startedAt: '2026-12-01T00:01:00.000Z',
      endedAt: '2026-12-01T00:01:05.000Z',
      status: 'paused',
    });

    expect(await rows()).toEqual([
      ['20261201T000100Z-bills-0000abcd', 'handoff', 'It needs your input to continue.'],
    ]);
  });

  it('records nothing until it is installed', async () => {
    await finishRun('20261201T000200Z-research-0000abcd', {
      task_id: 't',
      type: 'research',
      topic: 'x',
      started_at: '2026-12-01T00:02:00.000Z',
      status: 'ok',
    });

    expect(await rows()).toEqual([]);
  });
});
