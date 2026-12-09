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

  it.each(DRAWER_COMMANDS)(
    'leaves the model choice’s options out of the %s drawer (FEAT-074)',
    (command) => {
      const owned = registryPlaces(command).filter((item) =>
        ['provider', 'model', 'llm'].includes(item.attribute),
      );

      for (const { long, place } of owned) {
        expect({ long, place }).toEqual({
          long,
          place: { excluded: 'In the goal bar’s model choice.' },
        });
      }
    },
  );

  it('the ask, research and do drawers each lose provider, model and --no-llm', () => {
    const owned = (command: (typeof DRAWER_COMMANDS)[number]) =>
      registryPlaces(command)
        .filter((item) => item.place !== null && 'excluded' in item.place)
        .filter((item) => ['provider', 'model', 'llm'].includes(item.attribute))
        .map((item) => item.long)
        .sort();

    expect(owned('ask')).toEqual(['--model', '--no-llm', '--provider']);
    expect(owned('research')).toEqual(['--model', '--no-llm', '--provider']);
    expect(owned('do')).toEqual(['--model', '--no-llm', '--provider']);
  });

  it('puts the shared model and browser options in Model and browser', () => {
    const groupOf = (command: (typeof DRAWER_COMMANDS)[number]) =>
      Object.fromEntries(
        registryPlaces(command).flatMap(({ attribute, place }) =>
          place !== null && !('excluded' in place) && place.group === 'model'
            ? [[attribute, place.label]]
            : [],
        ),
      );

    expect(OPTION_GROUP_TITLES.model).toBe('Model and browser');
    expect(OPTION_GROUP_ORDER.at(-1)).toBe('model');
    expect(groupOf('ask')).toEqual({
      thinking: 'Thinking level',
      authSecret: 'Model key reference',
      screenshots: 'Take no screenshots',
      browser: 'Browser',
      browserPath: 'Browser program',
      cache: 'Skip the cache',
    });
    for (const command of DRAWER_COMMANDS) {
      for (const label of Object.values(groupOf(command))) {
        expect([
          'Thinking level',
          'Model key reference',
          'Take no screenshots',
          'Browser',
          'Browser program',
          'Skip the cache',
        ]).toContain(label);
      }
    }
  });
});
