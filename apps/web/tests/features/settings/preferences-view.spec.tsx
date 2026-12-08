/**
 * Settings › Preferences as Interface Study 02 `Settings-preferences` draws
 * it (FEAT-073 TASK-012): sections from the catalog, source tags, saving
 * through `prefs set`, rollback with the error inline, live theme, twin.
 */

import { act, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { CommandInvocation, PreferenceRow, ProfileResult } from '@yantra/protocol';
import { formatInvocation } from '@yantra/protocol/commands';
import { describe, expect, it } from 'vitest';

import { displayInvocation } from '../../../src/features/cockpit/cli-twin.js';
import {
  PREFERENCES_INTRO,
  prefsTwinText,
} from '../../../src/features/settings/PreferencesView.js';
import { startPreferences } from '../../../src/prefs/apply-preferences.js';
import { expectNoAxeViolations } from '../../support/axe.js';
import { readAnswer } from '../../support/cli-documents.js';
import { FakeRpc, renderAt } from '../../support/fake-rpc.js';

function rowsOf(overrides: Record<string, unknown>): PreferenceRow[] {
  const values: Record<string, unknown> = {
    'ui.theme': 'system',
    'ui.surfaces': 'glass',
    'defaults.length': 'medium',
    'defaults.detail': 'standard',
    'defaults.search_provider': 'auto',
    'agent.tool_timeout': '3m',
    'agent.thinking': null,
    'context.location': true,
    'context.screenshots': false,
    'personalization.interests': [],
    ...overrides,
  };
  return Object.entries(values).map(([key, value]) => ({
    key,
    value,
    source: key === 'locale.units' ? 'learned' : 'user',
    approved: true,
    provenance: 'profile.yaml',
  }));
}

function profile(overrides: Record<string, unknown> = {}): ProfileResult {
  return {
    schemaVersion: '0.2',
    kind: 'profile',
    profilePath: '/home/u/.yantra/profile.yaml',
    preferences: rowsOf(overrides),
  };
}

class PrefsHost extends FakeRpc {
  public current: Record<string, unknown> = { 'defaults.length': 'long' };
  public refuse: string | null = null;

  public constructor() {
    super();
    this.answer('read.profile', (params) =>
      readAnswer('ProfileResult', profile(this.current))(params),
    );
    this.answer('read.prefs.list', { schema: null, value: { rows: [] }, next_cursor: null });
    this.answer('command.invoke', (params) => {
      const invocation = params.invocation as CommandInvocation;
      const [, key, raw] = invocation.argv as [string, string, string];
      queueMicrotask(() => {
        if (this.refuse !== null) {
          this.notify('invocation.result', {
            invocation_id: invocation.invocation_id,
            outcome: {
              type: 'error',
              exit_code: 2,
              code: 'validation',
              message: this.refuse,
              remediation: null,
            },
          });
          return;
        }
        this.current = { ...this.current, [key]: raw };
        this.notify('invocation.result', {
          invocation_id: invocation.invocation_id,
          outcome: { type: 'result', exit_code: 0, envelope: null, text: null },
        });
      });
      return {
        invocation_id: invocation.invocation_id,
        state: 'queued',
        execution_class: 'mutate',
        path: invocation.path,
        run_id: null,
        queued_at: '2026-12-05T00:00:00.000Z',
        review: null,
        result: null,
      };
    });
  }
}

function row(key: string): HTMLElement {
  return document.querySelector<HTMLElement>(`[data-preference="${key}"]`)!;
}

async function openPreferences(rpc: FakeRpc = new PrefsHost(), path = '/settings/preferences') {
  const rendered = await renderAt(path, rpc);
  await waitFor(() => {
    expect(document.querySelector('[data-part="preferences"]')).not.toBeNull();
  });
  return rendered;
}

describe('@no-llm Settings › Preferences', () => {
  it('draws the sections in catalog order, without the model rows', async () => {
    await openPreferences();
    expect(screen.getByText(PREFERENCES_INTRO)).toBeDefined();
    const sections = [...document.querySelectorAll<HTMLElement>('[data-group]')].map(
      (section) => section.dataset.group,
    );
    expect(sections).toEqual([
      'appearance',
      'results',
      'agent',
      'privacy',
      'region',
      'personalization',
    ]);
    expect(row('agent.model')).toBeNull();
    expect(row('agent.provider')).toBeNull();
    expect(screen.getByRole('link', { name: 'Settings › Models' })).toBeDefined();
  });

  it('puts the sensitive grants under Privacy', async () => {
    await openPreferences();
    const privacy = screen.getByRole('region', { name: 'Privacy' });
    expect(privacy.contains(row('context.location'))).toBe(true);
    expect(privacy.contains(row('context.screenshots'))).toBe(true);
    expect(within(privacy).getByText(/raw, unmasked page screenshots/u)).toBeDefined();
  });

  it('says where each value came from', async () => {
    await openPreferences();
    expect(row('defaults.length').querySelector('[data-part="source"]')!.textContent).toBe(
      'Set by you',
    );
    expect(row('ui.theme').querySelector('[data-part="source"]')!.textContent).toBe('Default');
    // Not in the profile at all: the built-in default.
    expect(row('locale.city').querySelector('[data-part="source"]')!.textContent).toBe('Default');
  });

  it('saves a change through prefs set and shows the confirmed value', async () => {
    const user = userEvent.setup();
    const rpc = new PrefsHost();
    await openPreferences(rpc);
    await user.click(within(row('defaults.length')).getByRole('radio', { name: 'Short' }));
    await waitFor(() => {
      expect(rpc.paramsOf('command.invoke')).toHaveLength(1);
    });
    const invocation = rpc.paramsOf('command.invoke')[0]!.invocation as CommandInvocation;
    expect(invocation.path).toEqual(['prefs']);
    expect(invocation.argv).toEqual(['set', 'defaults.length', 'short']);
    await waitFor(() => {
      expect(row('defaults.length').dataset.pending).toBe('false');
    });
    expect(
      within(row('defaults.length')).getByRole('radio', { name: 'Short' }).matches(':checked'),
    ).toBe(true);
    expect(rpc.paramsOf('read.profile').length).toBeGreaterThan(1);
  });

  it('rolls back a refused value and shows the command’s message', async () => {
    const user = userEvent.setup();
    const rpc = new PrefsHost();
    rpc.refuse = 'invalid value for "agent.tool_timeout": expected a duration such as 45s or 3m';
    await openPreferences(rpc);
    const field = within(row('agent.tool_timeout')).getByRole('textbox');
    await user.clear(field);
    await user.type(field, 'soon{Enter}');
    expect(
      await within(row('agent.tool_timeout')).findByText(
        'invalid value for "agent.tool_timeout": expected a duration such as 45s or 3m',
      ),
    ).toBeDefined();
    await waitFor(() => {
      expect((field as HTMLInputElement).value).toBe('3m');
    });
  });

  it('applies a theme change through prefs.changed', async () => {
    const user = userEvent.setup();
    const rpc = new PrefsHost();
    await openPreferences(rpc);
    // The app starts this at boot (`bootstrap.ts`); the test router does not.
    const stop = startPreferences(rpc, document.documentElement);
    await user.click(within(row('ui.theme')).getByRole('radio', { name: 'Dark' }));
    await waitFor(() => {
      expect(rpc.paramsOf('command.invoke')).toHaveLength(1);
    });
    act(() => {
      rpc.notify('prefs.changed', { keys: ['ui.theme'] });
    });
    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('dark');
    });
    stop();
  });

  it('carries the twin for each row', async () => {
    await openPreferences();
    expect(row('defaults.length').querySelector('[data-part="twin"]')!.textContent).toBe(
      'yantra prefs set defaults.length long',
    );
    expect(prefsTwinText('locale.city', 'New York', 'posix')).toBe(
      "yantra prefs set locale.city 'New York'",
    );
    expect(prefsTwinText('agent.thinking', null, 'posix')).toBe(
      'yantra prefs set agent.thinking null',
    );
  });

  it('formats the twin through formatInvocation for each shell (REV-003)', () => {
    for (const shell of ['posix', 'powershell'] as const) {
      const expected = formatInvocation(
        displayInvocation(['prefs'], ['set', 'locale.city', "Coeur d'Alene"]),
        shell,
      );
      expect(expected.ok).toBe(true);
      if (expected.ok)
        expect(prefsTwinText('locale.city', "Coeur d'Alene", shell)).toBe(expected.text);
    }
    expect(prefsTwinText('locale.city', "Coeur d'Alene", 'powershell')).toBe(
      `yantra prefs set locale.city '"Coeur d''Alene"'`,
    );
    expect(prefsTwinText('personalization.interests', ['cycling', 'maps'], 'powershell')).toBe(
      `yantra prefs set personalization.interests '"cycling,maps"'`,
    );
  });

  it('brings the focused preference into view', async () => {
    await openPreferences(new PrefsHost(), '/settings/preferences?focus=agent.tool_timeout');
    expect(row('agent.tool_timeout').className).toContain('bg-accent-soft');
  });

  it('has no axe violations', async () => {
    const rendered = await openPreferences();
    await expectNoAxeViolations(rendered.container);
  });
});
