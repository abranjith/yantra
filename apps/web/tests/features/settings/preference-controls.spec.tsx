/** The kind → control mapping for preferences (FEAT-073 TASK-012). */

import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { PreferenceCatalogEntry } from '@yantra/protocol';
import { PREFERENCE_CATALOG } from '@yantra/protocol/preferences';
import { describe, expect, it, vi } from 'vitest';

import {
  controlFor,
  PreferenceControl,
  rawValue,
} from '../../../src/features/settings/preference-controls.js';

const ENTRIES: readonly PreferenceCatalogEntry[] = PREFERENCE_CATALOG;

function entry(key: string): PreferenceCatalogEntry {
  return ENTRIES.find((item) => item.key === key)!;
}

describe('@no-llm controlFor', () => {
  it.each([
    ['ui.theme', 'segmented'],
    ['locale.units', 'segmented'],
    ['defaults.search_provider', 'select'],
    ['agent.research_browse', 'switch'],
    ['context.location', 'switch'],
    ['agent.tool_timeout', 'text'],
    ['agent.max_tokens', 'text'],
    ['agent.thinking', 'text'],
    ['personalization.interests', 'tags'],
  ])('%s gets a %s', (key, control) => {
    expect(controlFor(entry(key))).toBe(control);
  });

  it('switches to a select above 4 values', () => {
    const values = ['a', 'b', 'c', 'd', 'e'].map((value) => ({ value, label: value }));
    expect(controlFor({ kind: 'enum', values: values.slice(0, 4) })).toBe('segmented');
    expect(controlFor({ kind: 'enum', values })).toBe('select');
  });
});

describe('@no-llm rawValue', () => {
  it('writes values the way prefs set takes them', () => {
    expect(rawValue(null)).toBe('null');
    expect(rawValue(true)).toBe('true');
    expect(rawValue(3)).toBe('3');
    expect(rawValue(['a', 'b'])).toBe('a,b');
    expect(rawValue('3m')).toBe('3m');
  });
});

describe('@no-llm PreferenceControl', () => {
  it('commits a segmented choice', async () => {
    const onCommit = vi.fn();
    render(
      <PreferenceControl
        entry={entry('ui.theme')}
        value="system"
        pending={false}
        onCommit={onCommit}
      />,
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(onCommit).toHaveBeenCalledWith('dark', 'dark');
  });

  it('commits a switch', async () => {
    const onCommit = vi.fn();
    render(
      <PreferenceControl
        entry={entry('context.screenshots')}
        value={false}
        pending={false}
        onCommit={onCommit}
      />,
    );
    await userEvent.click(screen.getByRole('switch', { name: 'Let the model see screenshots' }));
    expect(onCommit).toHaveBeenCalledWith('true', true);
  });

  it('commits text on Enter, and clears a nullable value', async () => {
    const onCommit = vi.fn();
    const { rerender } = render(
      <PreferenceControl
        entry={entry('agent.tool_timeout')}
        value="3m"
        pending={false}
        onCommit={onCommit}
      />,
    );
    const field = screen.getByRole('textbox', { name: 'Time limit for each step' });
    await userEvent.clear(field);
    await userEvent.type(field, '5m{Enter}');
    expect(onCommit).toHaveBeenCalledWith('5m', '5m');
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();

    rerender(
      <PreferenceControl
        entry={entry('agent.thinking')}
        value="high"
        pending={false}
        onCommit={onCommit}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onCommit).toHaveBeenLastCalledWith('null', null);
  });

  it('adds comma-separated tags and removes one', async () => {
    const onCommit = vi.fn();
    render(
      <PreferenceControl
        entry={entry('personalization.interests')}
        value={['cycling']}
        pending={false}
        onCommit={onCommit}
      />,
    );
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Add to Interests' }),
      'tea, maps{Enter}',
    );
    expect(onCommit).toHaveBeenCalledWith('cycling,tea,maps', ['cycling', 'tea', 'maps']);
    await userEvent.click(screen.getByRole('button', { name: 'Remove cycling' }));
    expect(onCommit).toHaveBeenLastCalledWith('', []);
  });
});
