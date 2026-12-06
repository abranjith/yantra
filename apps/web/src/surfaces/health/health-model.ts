/**
 * Health's order and words (FEAT-073 TASK-013, Interface Study 02
 * `Settings-health`), kept apart from the page so they can be tested.
 */

import type { DoctorCheck } from '@yantra/protocol';
import type { TwinShell } from '@yantra/ui';

import { hostShell, twinText } from '../../features/cockpit/cli-twin.js';

import { resolveRemediations } from './remediations.js';

/** The page's sentence under its title. */
export const HEALTH_INTRO =
  'Checks that Yantra can do its work on this computer. Problems come first, each with a fix.';

/** How many checks passed, warn ("to look at") and fail ("to fix"). */
export function healthCounts(checks: readonly DoctorCheck[]): {
  readonly passed: number;
  readonly warn: number;
  readonly fail: number;
} {
  return {
    passed: checks.filter((check) => check.status === 'ok').length,
    warn: checks.filter((check) => check.status === 'warn').length,
    fail: checks.filter((check) => check.status === 'fail').length,
  };
}

/** The checks that need attention: failures first, then warnings, each in doctor order. */
export function attentionChecks(checks: readonly DoctorCheck[]): readonly DoctorCheck[] {
  return [
    ...checks.filter((check) => check.status === 'fail'),
    ...checks.filter((check) => check.status === 'warn'),
  ];
}

/** Whether any check fails (the Settings menu marks Health then). */
export function hasFailures(checks: readonly DoctorCheck[]): boolean {
  return checks.some((check) => check.status === 'fail');
}

/**
 * The terminal twin of a check's first engineered fix: the command it runs,
 * or `yantra secret set <name>` for a credential it opens, for `shell` (the
 * computer's own by default). Null without one.
 */
export function remediationTwin(check: DoctorCheck, shell: TwinShell = hostShell()): string | null {
  for (const item of resolveRemediations(check)) {
    const action = item.action;
    if (action.kind === 'invoke') {
      const [first, ...rest] = action.path;
      if (first !== undefined) return twinText([first, ...rest], action.argv, shell);
    }
    if (action.kind === 'navigate' && action.route === 'settings/credentials') {
      const name = action.params.add;
      if (name !== undefined) return twinText(['secret', 'set'], [name], shell);
    }
  }
  return null;
}

const MINUTE = 60_000;

/** "just now", "2 min ago", "1 h ago". */
export function checkedWords(at: number, now: number = Date.now()): string {
  const minutes = Math.floor(Math.max(0, now - at) / MINUTE);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${String(minutes)} min ago`;
  return `${String(Math.floor(minutes / 60))} h ago`;
}
