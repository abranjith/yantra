/**
 * Health as Interface Study 02 `Settings-health` orders it (FEAT-073
 * TASK-013): failures, then warnings, then the passed list; the summary
 * counts; a button only for checks with an engineered fix; the Settings
 * menu's marker when a check fails.
 */

import { screen, waitFor, within } from '@testing-library/react';
import type { DoctorCheck, DoctorResult } from '@yantra/protocol';
import { formatInvocation } from '@yantra/protocol/commands';
import { describe, expect, it } from 'vitest';

import { displayInvocation } from '../../../src/features/cockpit/cli-twin.js';
import {
  attentionChecks,
  checkedWords,
  healthCounts,
  remediationTwin,
} from '../../../src/surfaces/health/health-model.js';
import { FakeRpc, renderAt } from '../../support/fake-rpc.js';

function check(
  id: string,
  status: DoctorCheck['status'],
  extra: Partial<DoctorCheck> = {},
): DoctorCheck {
  return { id, title: `Title ${id}`, status, summary: `Summary ${id}.`, ...extra };
}

const CHECKS: DoctorCheck[] = [
  check('config.valid', 'ok'),
  check('search.provider', 'warn', { details: { kind: 'scrape' } }),
  check('browser.compatibility', 'fail', { details: { compatibility: 'stale' } }),
  check('future.thing', 'warn'),
  check('data-dir.writable', 'ok'),
];

function result(checks: DoctorCheck[] = CHECKS): DoctorResult {
  return {
    checks,
    overall: checks.some((item) => item.status === 'fail')
      ? 'fail'
      : checks.some((item) => item.status === 'warn')
        ? 'warn'
        : 'ok',
    version: '0.0.1',
    platform: 'linux',
    nodeVersion: 'v24.15.0',
  };
}

describe('@no-llm health order and words', () => {
  it('puts failures before warnings, each in doctor order', () => {
    expect(attentionChecks(CHECKS).map((item) => item.id)).toEqual([
      'browser.compatibility',
      'search.provider',
      'future.thing',
    ]);
  });

  it('counts passed, to look at and to fix', () => {
    expect(healthCounts(CHECKS)).toEqual({ passed: 2, warn: 2, fail: 1 });
  });

  it('gives a twin only for an engineered fix', () => {
    expect(remediationTwin(CHECKS[2]!, 'posix')).toBe('yantra browser check');
    expect(remediationTwin(CHECKS[1]!, 'posix')).toBe('yantra secret set tavily.api_key');
    expect(remediationTwin(CHECKS[3]!, 'posix')).toBeNull();
  });

  it('formats each fix twin through formatInvocation for each shell (REV-003)', () => {
    for (const shell of ['posix', 'powershell', 'cmd'] as const) {
      const browser = formatInvocation(displayInvocation(['browser', 'check'], []), shell);
      const secret = formatInvocation(
        displayInvocation(['secret', 'set'], ['tavily.api_key']),
        shell,
      );
      expect(browser.ok && secret.ok).toBe(true);
      if (browser.ok) expect(remediationTwin(CHECKS[2]!, shell)).toBe(browser.text);
      if (secret.ok) expect(remediationTwin(CHECKS[1]!, shell)).toBe(secret.text);
    }
  });

  it('says when it last checked', () => {
    expect(checkedWords(1_000, 31_000)).toBe('just now');
    expect(checkedWords(0, 2 * 60_000)).toBe('2 min ago');
    expect(checkedWords(0, 3 * 60 * 60_000)).toBe('3 h ago');
  });
});

describe('@no-llm Health page order', () => {
  it('shows Needs attention in order, then Passed, with buttons only for engineered fixes', async () => {
    await renderAt('/health', new FakeRpc().answer('read.doctor', result()));
    const attention = await screen.findByTestId('health-attention');
    const items = [...attention.querySelectorAll<HTMLElement>('[data-check]')];
    expect(items.map((item) => item.dataset.check)).toEqual([
      'browser.compatibility',
      'search.provider',
      'future.thing',
    ]);
    expect(within(items[0]!).getByRole('button', { name: 'Run browser check' })).toBeDefined();
    expect(within(items[1]!).getByRole('button', { name: 'Add a search key' })).toBeDefined();
    expect(within(items[2]!).queryByRole('button')).toBeNull();

    const passed = screen.getByTestId('health-passed');
    expect(
      [...passed.querySelectorAll<HTMLElement>('[data-check]')].map((item) => item.dataset.check),
    ).toEqual(['config.valid', 'data-dir.writable']);

    const summary = screen.getByTestId('health-summary');
    expect(summary.textContent).toContain('2 passed');
    expect(summary.textContent).toContain('2 to look at');
    expect(summary.textContent).toContain('1 to fix');
  });

  it('marks Health in the Settings menu when a check fails, and not otherwise', async () => {
    await renderAt('/health', new FakeRpc().answer('read.doctor', result()));
    const nav = await screen.findByRole('navigation', { name: 'Settings' });
    await waitFor(() => {
      expect(within(nav).getByRole('img', { name: '1 to fix' })).toBeDefined();
    });
  });

  it('draws no marker when nothing fails', async () => {
    await renderAt(
      '/health',
      new FakeRpc().answer('read.doctor', result(CHECKS.filter((item) => item.status !== 'fail'))),
    );
    await screen.findByTestId('health-summary');
    const nav = screen.getByRole('navigation', { name: 'Settings' });
    expect(nav.querySelector('[data-part="health-marker"]')).toBeNull();
    expect(screen.getByTestId('health-summary').textContent).not.toContain('to fix');
  });
});
