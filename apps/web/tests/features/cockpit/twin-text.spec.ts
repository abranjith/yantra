// @no-llm
/**
 * Plain-text twins (FEAT-073 review REV-003): every row and tooltip twin goes
 * through `formatInvocation`, for the computer's own shell, and keeps its
 * secret refusal.
 */

import { CommandInvocation } from '@yantra/protocol';
import { formatInvocation } from '@yantra/protocol/commands';
import { describe, expect, it } from 'vitest';

import {
  DISPLAY_INVOCATION_ID,
  displayInvocation,
  twinText,
} from '../../../src/features/cockpit/cli-twin.js';

describe('@no-llm display invocations', () => {
  it('are valid invocations, so the secret check can parse them', () => {
    const invocation = displayInvocation(['secret', 'set'], ['tavily.api_key']);
    expect(CommandInvocation.safeParse(invocation).success).toBe(true);
    expect(invocation.invocation_id).toBe(DISPLAY_INVOCATION_ID);
    expect(invocation.cwd).toBe('/');
  });

  it('copy argv rather than sharing it', () => {
    const argv = ['check'];
    const invocation = displayInvocation(['browser'], argv);
    argv.push('--json');
    expect(invocation.argv).toEqual(['check']);
  });
});

describe('@no-llm twinText', () => {
  it('equals formatInvocation for every shell', () => {
    const path = ['run'] as const;
    const argv = ['notes', '-p', "title=it's here"];
    for (const shell of ['posix', 'powershell', 'cmd'] as const) {
      const expected = formatInvocation(displayInvocation([...path], argv), shell);
      expect(expected.ok).toBe(true);
      if (expected.ok) expect(twinText([...path], argv, shell)).toBe(expected.text);
    }
  });

  it('writes the secret-taking command without its value', () => {
    expect(twinText(['secret', 'set'], ['tavily.api_key'], 'posix')).toBe(
      'yantra secret set tavily.api_key',
    );
    expect(twinText(['secret', 'set'], ['tavily.api_key'], 'powershell')).toBe(
      'yantra secret set tavily.api_key',
    );
  });

  it('never prints a secret value: it says why instead', () => {
    const text = twinText(['secret', 'set'], ['tavily.api_key', 'sk-live-canary'], 'posix');
    expect(text).not.toContain('sk-live-canary');
    expect(text).toMatch(/secret/u);
  });

  it('says why when the shell cannot carry the command', () => {
    const text = twinText(['prefs'], ['set', 'locale.city', '100% Town'], 'cmd');
    expect(text).toMatch(/^cmd cannot run this command/u);
  });

  it('defaults to the computer’s own shell (POSIX under the test DOM)', () => {
    expect(twinText(['prefs'], ['set', 'locale.city', 'New York'])).toBe(
      "yantra prefs set locale.city 'New York'",
    );
  });
});
