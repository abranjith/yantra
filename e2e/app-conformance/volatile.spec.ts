/**
 * @no-llm The conformance harness's volatile-text patterns (FEAT-073 review
 * REV-002). Each sample is text a Linux CI capture showed changing between
 * runs; the stable text beside it must survive.
 */

import { describe, expect, it } from 'vitest';

import {
  literalPattern,
  VOLATILE_TEXT_PATTERNS,
  volatilePatterns,
  volatileSpans,
} from './volatile.js';

/** The matched substrings of `text`, in the order found. */
function masked(text: string, literals: readonly string[] = []): string[] {
  return volatileSpans(text, volatilePatterns(literals)).map(([start, end]) =>
    text.slice(start, end),
  );
}

describe('@no-llm conformance volatile text', () => {
  it('masks only the timestamp of a run id, keeping its kind and suffix', () => {
    expect(masked('20261208T140200Z-research-3f9a1c07')).toEqual(['20261208T140200Z']);
    expect(masked('yantra show 20261208T140200Z-r…')).toEqual(['20261208T140200Z']);
  });

  it('masks ISO timestamps, clock times and dates', () => {
    expect(masked('Environment captured (at 2026-12-08T15:28:48.135Z)')).toEqual([
      '2026-12-08T15:28:48.135Z',
    ]);
    expect(masked('if nobody answers by 03:36 PM, the run stops')).toEqual(['03:36 PM']);
    expect(masked('Dec 8, 2026, 2:03 PM')).toEqual(['Dec 8, 2026', '2:03 PM']);
    expect(masked('December 12, 2026')).toEqual(['December 12, 2026']);
  });

  it('masks live elapsed and relative times but not seeded durations', () => {
    expect(masked('4m 41s')).toEqual(['4m 41s']);
    expect(masked('1h 2m 3s')).toEqual(['1h 2m 3s']);
    expect(masked('captured 38 seconds ago')).toEqual(['38 seconds ago']);
    expect(masked('1 minute ago')).toEqual(['1 minute ago']);
    // The Ledger's Took column is seeded and stays.
    expect(masked('4 min 12 s')).toEqual([]);
    expect(masked('38.0 s')).toEqual([]);
  });

  it('masks a four-part browser version but not a three-part app version', () => {
    expect(masked('external Chrome 158.0.8127.88 at /opt/google/chrome')).toEqual([
      '158.0.8127.88',
    ]);
    expect(masked('Yantra version 0.0.0')).toEqual([]);
  });

  it('leaves the stable text of a capture alone', () => {
    for (const text of [
      'Compare commuter e-bikes under $2,500 with hydraulic brakes',
      'Monthly on the 25th, 09:00',
      'Weekly on Monday, 07:30',
      '48210 in, 3120 out tokens, $0.11',
      '12 passed',
      'Data directory permissions are 0700.',
      'price-watch-orbit',
    ]) {
      expect({ text, masked: masked(text) }).toEqual({ text, masked: [] });
    }
  });

  it('masks every occurrence of a literal, whole', () => {
    const home = '/tmp/yantra-e2e-conformance-DUKFsH';
    expect(masked(`${home}/data/index.db is writable.`, [home])).toEqual([home]);
    expect(masked(`data=${home}/data (default), cache=${home}/cache`, [home])).toEqual([
      home,
      home,
    ]);
    expect(masked('Host PID 48478', ['48478'])).toEqual(['48478']);
    // Not inside a longer number, word or path segment.
    expect(masked('148478 484781 a48478 x-48478', ['48478'])).toEqual([]);
  });

  it('escapes literals and ignores empty ones', () => {
    expect(literalPattern('C:\\Temp\\home (1)').test('at C:\\Temp\\home (1).')).toBe(true);
    expect(volatilePatterns(['', 'x'])).toHaveLength(VOLATILE_TEXT_PATTERNS.length + 1);
  });

  it('gives spans that slice back to the match', () => {
    const text = 'by 03:36 PM on Dec 8, 2026';
    for (const [start, end] of volatileSpans(text, VOLATILE_TEXT_PATTERNS)) {
      expect(start).toBeLessThan(end);
      expect(end).toBeLessThanOrEqual(text.length);
    }
  });
});
