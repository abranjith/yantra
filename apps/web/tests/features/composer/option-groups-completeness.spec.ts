/**
 * Every composer option has a place in the Options drawer (FEAT-073 TASK-004).
 */

import { KNOWN_DEAD_OPTIONS } from '@yantra/protocol/commands';
import { describe, expect, it } from 'vitest';

import {
  DRAWER_COMMANDS,
  OPTION_GROUP_ORDER,
  OPTION_GROUP_TITLES,
  placeOf,
  placementOf,
  registryPlaces,
} from '../../../src/features/composer/option-groups.js';

describe('@no-llm option groups', () => {
  it.each(DRAWER_COMMANDS)('places or excludes every %s option', (command) => {
    const places = registryPlaces(command);

    expect(places.length).toBeGreaterThan(0);
    const unplaced = places.filter((item) => item.place === null).map((item) => item.long);
    expect({ command, unplaced }).toEqual({ command, unplaced: [] });
  });

  it.each(DRAWER_COMMANDS)('gives every placed %s option one group and a label', (command) => {
    for (const { long, place } of registryPlaces(command)) {
      if (place === null || 'excluded' in place) continue;
      expect({ long, group: OPTION_GROUP_ORDER.includes(place.group) }).toEqual({
        long,
        group: true,
      });
      expect(place.label.trim().length).toBeGreaterThan(0);
      expect(place.label.length).toBeLessThanOrEqual(60);
    }
  });

  it.each(DRAWER_COMMANDS)('names the reason for every excluded %s option', (command) => {
    for (const { long, place } of registryPlaces(command)) {
      if (place === null || !('excluded' in place)) continue;
      expect({ long, reason: place.excluded.trim().length > 10 }).toEqual({ long, reason: true });
    }
  });

  it('excludes the output-only flags and known dead controls', () => {
    for (const command of DRAWER_COMMANDS) {
      for (const { long, place } of registryPlaces(command)) {
        if (['--json', '--format', '--no-color', '--detail', '--open'].includes(long)) {
          expect({ command, long, excluded: place !== null && 'excluded' in place }).toEqual({
            command,
            long,
            excluded: true,
          });
        }
      }
    }
    for (const dead of KNOWN_DEAD_OPTIONS) {
      if (!(DRAWER_COMMANDS as readonly string[]).includes(dead.command)) continue;
      const place = placeOf(dead.command as 'run', 'anything', dead.option);
      expect(place !== null && 'excluded' in place).toBe(true);
    }
  });

  it('fails an option nobody has placed', () => {
    expect(placeOf('research', 'brandNewOption', '--brand-new-option')).toBeNull();
    expect(placementOf('research', 'brandNewOption', '--brand-new-option')).toBeNull();
  });

  it('uses the Study 02 words for research', () => {
    const label = (attribute: string, long: string) =>
      placementOf('research', attribute, long)?.label;

    expect(label('depth', '--depth')).toBe('Research hops');
    expect(label('maxSources', '--max-sources')).toBe('Most sources to gather');
    expect(label('length', '--length')).toBe('Length');
    expect(label('template', '--template')).toBe('Shape the Brief with a template');
    expect(label('searchProvider', '--search-provider')).toBe('Search with');
    expect(label('browse', '--no-browse')).toBe('Read pages in the browser');
    expect(label('maxLlmCalls', '--max-llm-calls')).toBe('Most model calls');
    expect(placementOf('research', 'browse', '--no-browse')?.inverted).toBe(true);
  });

  it('puts the shared model and browser options in the collapsed group', () => {
    for (const attribute of ['provider', 'model', 'thinking', 'browser', 'browserPath']) {
      expect(placementOf('do', attribute, `--${attribute}`)?.group).toBe('advanced');
    }
    expect(OPTION_GROUP_TITLES.advanced).toBe('Model, browser and output');
  });
});
