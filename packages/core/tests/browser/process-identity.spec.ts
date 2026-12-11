import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

import { afterEach, describe, expect, it } from 'vitest';

import {
  NodeProcessLivenessProbe,
  UNKNOWN_START_TOKEN,
  currentProcessIdentity,
  identifyProcess,
  parseWindowsStartTimes,
  processExists,
  readStartToken,
  readStartTokens,
  resetCurrentProcessIdentity,
  windowsStartTimeArgs,
} from '../../src/browser/process-identity.js';

/** A real child that lives until it is killed, for liveness assertions. */
function spawnSleeper() {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    stdio: 'ignore',
    windowsHide: true,
  });
  const exited = new Promise<void>((resolveExit) => child.once('exit', () => resolveExit()));
  return { child, exited };
}

describe('@no-llm process identity', () => {
  afterEach(() => {
    resetCurrentProcessIdentity();
  });

  it('identifies the current process', async () => {
    const identity = await currentProcessIdentity();

    expect(identity.pid).toBe(process.pid);
    expect(identity.startToken.length).toBeGreaterThan(0);
  });

  it('memoizes the current identity', async () => {
    const first = await currentProcessIdentity();
    const second = await currentProcessIdentity();

    expect(second).toBe(first);
  });

  it('returns null for a pid that does not exist', async () => {
    // 2^22 + 1 is above every default pid_max, so it cannot be a live process.
    await expect(readStartToken(4_194_305)).resolves.toBeNull();
    await expect(identifyProcess(4_194_305)).resolves.toBeNull();
  });

  it.each([0, -1, 1.5, Number.NaN])('rejects the invalid pid %s', async (pid) => {
    await expect(readStartToken(pid)).resolves.toBeNull();
    expect(processExists(pid)).toBe(false);
  });

  it('reports a live child as alive and a dead one as dead', async () => {
    const probe = new NodeProcessLivenessProbe();
    const { child, exited } = spawnSleeper();
    try {
      const identity = await identifyProcess(child.pid!);
      expect(identity).not.toBeNull();

      await expect(probe.check(identity!)).resolves.toBe('alive');

      child.kill('SIGKILL');
      await exited;

      await expect(probe.check(identity!)).resolves.toBe('dead');
    } finally {
      if (child.exitCode === null) child.kill('SIGKILL');
    }
  });

  it('treats a reused pid as dead by comparing creation identity, never age', async () => {
    const probe = new NodeProcessLivenessProbe();
    const { child, exited } = spawnSleeper();
    try {
      const real = await identifyProcess(child.pid!);
      expect(real).not.toBeNull();

      // Same pid, different creation token — exactly what pid reuse looks like.
      const stale = { pid: real!.pid, startToken: `${real!.startToken}-stale` };

      await expect(probe.check(stale)).resolves.toBe('dead');
      await expect(probe.check(real!)).resolves.toBe('alive');
    } finally {
      child.kill('SIGKILL');
      await exited;
    }
  });

  it('reports unknown when a creation token cannot be compared', async () => {
    const probe = new NodeProcessLivenessProbe();

    const verdict = await probe.check({ pid: process.pid, startToken: UNKNOWN_START_TOKEN });

    expect(verdict).toBe('unknown');
  });

  it('falls back to an existence test on an unrecognized platform', async () => {
    await expect(readStartToken(process.pid, 'aix')).resolves.toBe(UNKNOWN_START_TOKEN);
    await expect(readStartToken(4_194_305, 'aix')).resolves.toBeNull();
  });
});

describe('@no-llm Windows start tokens', () => {
  it('truncates process-table ticks to the microseconds WMI reports', () => {
    const parsed = parseWindowsStartTimes('4242 134413471542616961\r\n17 134413471542616960\r\n');

    expect(parsed.get(4242)).toBe('134413471542616960');
    expect(parsed.get(17)).toBe('134413471542616960');
  });

  it('keeps every digit of a FILETIME beyond double precision', () => {
    // 2^53 + 19: a Number round-trip would change the last digits.
    const parsed = parseWindowsStartTimes('9 9007199254741011');

    expect(parsed.get(9)).toBe('9007199254741010');
  });

  it('ignores lines that are not a pid and a tick count', () => {
    const parsed = parseWindowsStartTimes(
      ['', 'Get-Process : Cannot find a process', '12 ', 'x 134413471542616961', '  8 100  '].join(
        '\n',
      ),
    );

    expect([...parsed]).toEqual([[8, '100']]);
  });

  it('queries the process table first and reaches WMI only as a fallback', () => {
    const script = windowsStartTimeArgs([12, 34]).at(-1)!;

    expect(script).toContain('@(12,34)');
    // A gone PID fails Get-Process; that must not fail the whole query.
    expect(script.trimEnd()).toMatch(/; exit 0$/u);
    expect(script.indexOf('Get-Process')).toBeGreaterThanOrEqual(0);
    expect(script.indexOf('Get-CimInstance')).toBeGreaterThan(script.indexOf('$null -eq $t'));
  });

  describe.skipIf(process.platform !== 'win32')('on a real Windows host', () => {
    it('answers the same token for one pid and for a batch', async () => {
      const single = await readStartToken(process.pid);
      const batch = await readStartTokens([process.pid, 4_194_305]);

      expect(single).toMatch(/^win32:\d+0$/u);
      expect(batch.get(process.pid)).toBe(single);
      expect(batch.get(4_194_305)).toBeNull();
    });

    // Identities recorded before the switch came from WMI; they must still
    // match. Skipped on CI, whose WMI is the stall this change avoids.
    it.skipIf(process.env.CI !== undefined)(
      'matches the token WMI produced for the same process',
      async () => {
        const { stdout } = await promisify(execFile)('powershell', [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `(Get-CimInstance Win32_Process -Filter "ProcessId=${process.pid}").CreationDate.ToFileTimeUtc()`,
        ]);

        await expect(readStartToken(process.pid)).resolves.toBe(`win32:${stdout.trim()}`);
      },
      20_000,
    );
  });
});
