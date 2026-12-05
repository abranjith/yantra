/** A template's Outline in words (FEAT-073 TASK-010). */

import type { TemplateSlotRow } from '@yantra/protocol';
import { describe, expect, it } from 'vitest';

import {
  documentGuidance,
  FREE_WORDS,
  isUnboundedList,
  outlineSlots,
  slotDetail,
  slotHeading,
  SOURCES_WORDS,
  unboundedNote,
} from '../../../src/features/library/template-outline.js';

function slot(overrides: Partial<TemplateSlotRow>): TemplateSlotRow {
  return {
    key: 'body',
    kind: 'markdown',
    heading: 'Body',
    constraints: {},
    columns: null,
    guidance: null,
    ...overrides,
  };
}

describe('@no-llm slotDetail', () => {
  it.each([
    [slot({ kind: 'text' }), FREE_WORDS],
    [slot({ kind: 'markdown' }), FREE_WORDS],
    [slot({ constraints: { maxWords: 60 } }), 'Up to 60 words'],
    [slot({ constraints: { minWords: 1 } }), 'At least 1 word'],
    [slot({ constraints: { minWords: 40, maxWords: 80 } }), '40 to 80 words'],
    [slot({ kind: 'text', constraints: { maxChars: 120 } }), 'Up to 120 characters'],
    [
      slot({ constraints: { maxWords: 60, maxChars: 400 } }),
      'Up to 60 words · up to 400 characters',
    ],
    [slot({ kind: 'list', constraints: { min: 2, max: 5 } }), '2 to 5 items'],
    [slot({ kind: 'list', constraints: { min: 1 } }), 'At least 1 item'],
    [slot({ kind: 'list', constraints: { max: 1 } }), 'Up to 1 item'],
    [slot({ kind: 'list', constraints: { min: 3, max: 3 } }), 'Exactly 3 items'],
    [slot({ kind: 'list' }), 'Any number of items'],
    [
      slot({
        kind: 'table',
        columns: ['Option', 'Price', 'Key spec', 'Catch'],
        constraints: { min: 3, max: 8 },
      }),
      'Columns: Option, Price, Key spec, Catch · 3 to 8 rows',
    ],
    [
      slot({ kind: 'table', columns: ['Budget', 'Pick', 'Why'], constraints: { min: 3, max: 3 } }),
      'Columns: Budget, Pick, Why · exactly 3 rows',
    ],
    [slot({ kind: 'table', columns: ['A'] }), 'Columns: A'],
    [slot({ key: 'sources', kind: 'sources' }), SOURCES_WORDS],
  ])('%#: %o reads as "%s"', (row, words) => {
    expect(slotDetail(row)).toBe(words);
  });

  it('ignores constraint values that are not numbers', () => {
    expect(slotDetail(slot({ constraints: { maxWords: '60' } }))).toBe(FREE_WORDS);
    expect(slotDetail(slot({ constraints: null }))).toBe(FREE_WORDS);
  });
});

describe('@no-llm unbounded lists', () => {
  it('flags a list with no maximum, and nothing else', () => {
    expect(isUnboundedList(slot({ kind: 'list', constraints: { min: 1 } }))).toBe(true);
    expect(isUnboundedList(slot({ kind: 'list' }))).toBe(true);
    expect(isUnboundedList(slot({ kind: 'list', constraints: { max: 8 } }))).toBe(false);
    expect(isUnboundedList(slot({ kind: 'table', columns: ['A'] }))).toBe(false);
    expect(isUnboundedList(slot({ kind: 'markdown' }))).toBe(false);
  });

  it('names the slot in its note', () => {
    const [changes] = outlineSlots([
      slot({ key: 'changes', kind: 'list', heading: 'What changed', constraints: { min: 1 } }),
    ]);
    expect(changes?.unbounded).toBe(true);
    expect(unboundedNote(changes!)).toEqual({
      title: '“What changed” has no upper limit.',
      advice:
        'A long list can crowd out the rest of the document. Add a maximum, for example 8 items.',
    });
  });
});

describe('@no-llm headings and guidance', () => {
  it('joins the heading path, or names a slot under no heading by its key', () => {
    expect(slotHeading({ key: 'prices', heading: 'Comparison > Prices' })).toBe(
      'Comparison › Prices',
    );
    expect(slotHeading({ key: 'title', heading: '' })).toBe('Title');
    expect(slotHeading({ key: 'title', heading: '(document root)' })).toBe('Title');
    expect(slotHeading({ key: 'key_facts', heading: '' })).toBe('Key facts');
  });

  it('keeps slot guidance and drops blank guidance', () => {
    const [a, b] = outlineSlots([
      slot({ key: 'a', guidance: 'Two sentences.' }),
      slot({ key: 'b', guidance: '  ' }),
    ]);
    expect(a?.guidance).toBe('Two sentences.');
    expect(b?.guidance).toBeNull();
  });

  it('words the whole-document guidance', () => {
    const template = {
      name: 'x',
      description: null,
      tags: [],
      hash: 'h',
      slotCount: 1,
    };
    expect(documentGuidance({ ...template, guidance: 'Cite every price.' })).toBe(
      'Whole document: Cite every price.',
    );
    expect(documentGuidance({ ...template, guidance: null })).toBe('No whole-document guidance.');
  });
});
