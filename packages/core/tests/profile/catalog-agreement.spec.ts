/**
 * The protocol preference catalog agrees with the profile schema (FEAT-073
 * TASK-012): the same keys, the same enum values, and `prefs set`
 * validation accepts exactly the catalog's choices.
 */

import { PREFERENCE_CATALOG, type PreferenceCatalogEntry } from '@yantra/protocol';
import { describe, expect, it } from 'vitest';

import {
  defaultProfile,
  flattenProfile,
  KNOWN_PREFERENCE_KEYS,
  validatePreference,
} from '../../src/profile/profile-file.js';

const ENTRIES: readonly PreferenceCatalogEntry[] = PREFERENCE_CATALOG;

describe('@no-llm preference catalog agreement', () => {
  it('covers exactly the keys the profile knows', () => {
    expect(new Set(ENTRIES.map((entry) => entry.key))).toEqual(new Set(KNOWN_PREFERENCE_KEYS));
  });

  it('accepts every catalog enum value and rejects others with the same message', () => {
    for (const entry of ENTRIES.filter((item) => item.kind === 'enum')) {
      for (const { value } of entry.values ?? []) {
        expect(validatePreference(entry.key, value).isOk).toBe(true);
      }
      const refused = validatePreference(entry.key, 'not-a-choice');
      expect(refused.isOk).toBe(false);
      if (!refused.isOk) expect(refused.error).toMatch(`invalid value for "${entry.key}"`);
    }
  });

  it('matches the profile defaults', () => {
    const defaults = flattenProfile(defaultProfile());
    for (const entry of ENTRIES) {
      expect(defaults.get(entry.key as never)).toEqual(entry.default);
    }
  });

  it('clears every nullable key with null, and no other', () => {
    for (const entry of ENTRIES) {
      if (entry.kind === 'boolean' || entry.kind === 'enum') continue;
      const cleared = validatePreference(entry.key, 'null');
      if (entry.nullable) {
        expect(cleared.isOk && cleared.value === null).toBe(true);
      } else {
        expect(cleared.isOk && cleared.value === null).toBe(false);
      }
    }
  });

  it('keeps the duration error prefs set gives', () => {
    const refused = validatePreference('agent.tool_timeout', 'soon');
    expect(refused.isOk).toBe(false);
    if (!refused.isOk) expect(refused.error).toMatch('invalid value for "agent.tool_timeout"');
    expect(validatePreference('defaults.detail', 'overview').isOk).toBe(true);
  });
});
