// @no-llm
/**
 * `yantra schedules --json` lists each schedule's fires in the next seven
 * days as `upcoming` (FEAT-073 TASK-011); a disabled schedule gives `[]`.
 * Terminal output does not change.
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';

import { resetPathCache, workflowsRoot } from '@yantra/core';
import { ScheduleRow } from '@yantra/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTerminalContext } from '../../src/adapters/terminal/terminal-adapter.js';
import { executeCommand } from '../../src/execute.js';
import { openScheduleStore } from '../../src/schedule-store.js';

const WORKFLOW =
  'version: 1\nname: demo\ndescription: Upcoming fixture\nsecurity_class: public\nparams: {}\nsecrets: []\ncookies: none\nsteps:\n  - id: s1\n    verb: navigate\n    url: https://fixture.example\n    scope: null\noutputs: []\n';

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'yantra-schedules-upcoming-'));
  vi.stubEnv('YANTRA_HOME', home);
  resetPathCache();
  await mkdir(workflowsRoot(), { recursive: true });
  await writeFile(join(workflowsRoot(), 'demo.yaml'), WORKFLOW);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  resetPathCache();
  await rm(home, { recursive: true, force: true });
});

async function cli(argv: readonly string[]): Promise<{ stdout: string; code: number }> {
  let stdout = '';
  const sink = (append: (text: string) => void) =>
    new Writable({
      write(chunk, _encoding, callback) {
        append(String(chunk));
        callback();
      },
    });
  const context = createTerminalContext({
    env: { LLM_PROVIDER: 'none' },
    cwd: home,
    isTty: false,
    stdout: sink((text) => {
      stdout += text;
    }),
    stderr: sink(() => undefined),
  });
  const result = await executeCommand([...argv], context);
  return { stdout, code: result.exitCode };
}

async function schedule(cron: string): Promise<string> {
  const registered = await cli(['schedule', 'demo', '--cron', cron, '--json']);
  expect(registered.code).toBe(0);
  return (JSON.parse(registered.stdout) as { id: string }).id;
}

describe('yantra schedules --json upcoming', () => {
  it('lists the next seven days of fires, in order, inside the window', async () => {
    await schedule('0 8 * * *');
    const before = Date.now();
    const listed = await cli(['schedules', '--json']);
    expect(listed.code).toBe(0);
    const [row] = (JSON.parse(listed.stdout) as unknown[]).map((item) => ScheduleRow.parse(item));

    const upcoming = row?.upcoming ?? [];
    // A daily fire lands 7 times in any 7-day window (once more only if the
    // window starts exactly on a fire).
    expect(upcoming.length).toBeGreaterThanOrEqual(6);
    expect(upcoming.length).toBeLessThanOrEqual(7);
    const times = upcoming.map((iso) => Date.parse(iso));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times.every((time) => time > before - 1_000)).toBe(true);
    expect(times.every((time) => time <= before + 7 * 24 * 60 * 60 * 1000 + 60_000)).toBe(true);
    expect(upcoming[0]).toBe(row?.nextFireAt);
  });

  it('caps a frequent schedule at 50', async () => {
    await schedule('*/5 * * * *');
    const listed = await cli(['schedules', '--json']);
    const [row] = JSON.parse(listed.stdout) as { upcoming: string[] }[];
    expect(row?.upcoming).toHaveLength(50);
  });

  it('counts fires per local day for all seven days, past the cap (REV-004)', async () => {
    await schedule('0 * * * *');
    const listed = await cli(['schedules', '--json']);
    const [row] = (JSON.parse(listed.stdout) as unknown[]).map((item) => ScheduleRow.parse(item));
    const days = row?.upcomingDays ?? [];
    expect(days).toHaveLength(7);
    const today = new Date();
    const key = (date: Date): string =>
      `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    expect(days[0]?.date).toBe(key(today));
    expect(days[6]?.date).toBe(
      key(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 6)),
    );
    // Every later day is a whole day of hourly fires (23–25 across a DST change),
    // although the 50-fire list ends on day two or three.
    for (const day of days.slice(1)) {
      expect(day.count).toBeGreaterThanOrEqual(23);
      expect(day.count).toBeLessThanOrEqual(25);
    }
    expect(row?.upcoming).toHaveLength(50);
  });

  it('gives a disabled schedule no upcoming fires', async () => {
    const id = await schedule('0 8 * * *');
    const handle = await openScheduleStore();
    expect(handle).not.toBeNull();
    try {
      const disabled = await handle!.store.setEnabled(id, false);
      expect(disabled.isOk).toBe(true);
    } finally {
      handle!.close();
    }
    const listed = await cli(['schedules', '--json']);
    const [row] = JSON.parse(listed.stdout) as {
      upcoming: string[];
      upcomingDays: unknown[];
      nextFireAt: string | null;
    }[];
    expect(row?.upcoming).toEqual([]);
    expect(row?.upcomingDays).toEqual([]);
    expect(row?.nextFireAt).toBeNull();
  });

  it('keeps the terminal table free of upcoming fires', async () => {
    await schedule('0 8 * * *');
    const listed = await cli(['schedules']);
    expect(listed.stdout).toContain('NEXT FIRE');
    expect(listed.stdout).not.toContain('upcoming');
    expect(listed.stdout).not.toContain('upcomingDays');
  });
});
