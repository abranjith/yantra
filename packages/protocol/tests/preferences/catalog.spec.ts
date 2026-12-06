/** The preference catalog's own rules (FEAT-073 TASK-012). */

import { describe, expect, it } from 'vitest';

import {
  PREFERENCE_CATALOG,
  PREFERENCE_GROUP_LABELS,
  PREFERENCE_GROUPS,
  preferenceEntry,
  preferenceValues,
  type PreferenceCatalogEntry,
} from '../../src/preferences/catalog.js';

const ENTRIES: readonly PreferenceCatalogEntry[] = PREFERENCE_CATALOG;

describe('@no-llm PREFERENCE_CATALOG', () => {
  it('lists 23 unique keys', () => {
    const keys = ENTRIES.map((entry) => entry.key);
    expect(keys).toHaveLength(23);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('gives every enum its values, and no other kind any', () => {
    for (const entry of ENTRIES) {
      if (entry.kind === 'enum') {
        expect(entry.values?.length ?? 0).toBeGreaterThan(0);
        const values = entry.values!.map((value) => value.value);
        expect(new Set(values).size).toBe(values.length);
        expect(values).toContain(entry.default);
      } else {
        expect(entry.values).toBeUndefined();
      }
    }
  });

  it('keeps labels to 60 characters and help to 160', () => {
    for (const entry of ENTRIES) {
      expect(entry.label.length).toBeLessThanOrEqual(60);
      expect(entry.help.length).toBeLessThanOrEqual(160);
      expect(entry.label.trim()).not.toBe('');
      expect(entry.help.trim()).not.toBe('');
    }
  });

  it('puts every entry in a known section, and sensitive grants under Privacy', () => {
    for (const entry of ENTRIES) {
      expect(PREFERENCE_GROUPS).toContain(entry.group);
      if (entry.sensitive) expect(entry.group).toBe('privacy');
    }
    expect(Object.keys(PREFERENCE_GROUP_LABELS)).toEqual([...PREFERENCE_GROUPS]);
  });

  it('reads the deviations the feature spec records', () => {
    expect(preferenceEntry('context.location')).toMatchObject({
      kind: 'boolean',
      sensitive: true,
      label: 'Share my city when a goal needs it',
    });
    expect(preferenceValues('defaults.detail')).toEqual(['overview', 'standard', 'full']);
    expect(preferenceValues('defaults.search_provider')).toHaveLength(5);
    expect(preferenceEntry('agent.thinking')).toMatchObject({ kind: 'string', nullable: true });
    expect(preferenceEntry('agent.tool_timeout')?.kind).toBe('duration');
    expect(preferenceEntry('agent.model')?.surface).toBe('models');
    expect(preferenceEntry('nope')).toBeUndefined();
  });
});
