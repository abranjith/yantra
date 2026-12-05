/**
 * The consequence-based approve control (FEAT-073 TASK-008): a hold for
 * anything hard or impossible to undo, or unknown; a button for a reversible
 * step. Live and parked consents follow the same rule.
 */

import type { InboxItem } from '@yantra/protocol';
import { describe, expect, it } from 'vitest';

import {
  approveControlFor,
  consequenceWords,
} from '../../../src/features/inbox/approve-control.js';

const CASES = [
  ['irreversible', 'hold'],
  ['hard_to_reverse', 'hold'],
  ['unknown', 'hold'],
  ['reversible', 'button'],
] as const;

describe('@no-llm approveControlFor', () => {
  for (const kind of ['consent_live', 'consent_parked'] satisfies InboxItem['kind'][]) {
    it.each(CASES)(`${kind}: %s takes a %s`, (consequence, control) => {
      expect(approveControlFor({ consequence })).toBe(control);
    });
  }

  it('words every consequence', () => {
    expect(CASES.map(([consequence]) => consequenceWords(consequence))).toEqual([
      'Can’t be undone',
      'Hard to undo',
      'Not known whether it can be undone',
      'Can be undone',
    ]);
  });
});
