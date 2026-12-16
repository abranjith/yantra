// @no-llm
/**
 * The one run-status vocabulary the CLI and the app share: five labels, the
 * `--status` words typed for them, the shortfall rule for `partial`, and the
 * one-line reason a run that did not simply finish carries.
 */

import { describe, expect, it } from 'vitest';

import {
  OUTCOME_LABELS,
  OUTCOME_ORDER,
  OUTCOME_REASON_MAX,
  SHORTFALL_NOTICE_KINDS,
  TaskOutcome,
  describeOutcome,
  isShortfallNotice,
  outcomeFlagWord,
  outcomeFromWord,
} from '../src/index.js';

describe('OUTCOME_LABELS', () => {
  it('words the five outcomes as Done, Partial, Needs you, Failed and Stopped', () => {
    expect(OUTCOME_ORDER.map((outcome) => OUTCOME_LABELS[outcome])).toEqual([
      'Done',
      'Partial',
      'Needs you',
      'Failed',
      'Stopped',
    ]);
  });

  it('covers every task outcome exactly once', () => {
    expect([...OUTCOME_ORDER].sort()).toEqual([...TaskOutcome.options].sort());
    expect(new Set(Object.values(OUTCOME_LABELS)).size).toBe(OUTCOME_ORDER.length);
  });
});

describe('outcome flag words', () => {
  it.each([
    ['fulfilled', 'done'],
    ['partial', 'partial'],
    ['handoff', 'needs-you'],
    ['failed', 'failed'],
    ['aborted', 'stopped'],
  ] as const)('types %s as %s', (outcome, word) => {
    expect(outcomeFlagWord(outcome)).toBe(word);
    expect(outcomeFromWord(word)).toBe(outcome);
  });

  it.each([
    ['Done', 'fulfilled'],
    ['NEEDS YOU', 'handoff'],
    ['needs_you', 'handoff'],
    [' stopped ', 'aborted'],
    ['fulfilled', 'fulfilled'],
    ['aborted', 'aborted'],
  ] as const)('reads %j as %s', (word, outcome) => {
    expect(outcomeFromWord(word)).toBe(outcome);
  });

  it.each(['succeeded', 'completed', 'ok', 'unknown', '', 'needs'])('rejects %j', (word) => {
    expect(outcomeFromWord(word)).toBeNull();
  });
});

describe('shortfall notices', () => {
  it('counts only too little evidence, an unmet contract and a spent budget', () => {
    expect([...SHORTFALL_NOTICE_KINDS].sort()).toEqual([
      'budget_exhausted',
      'contract_gap',
      'limited_evidence',
    ]);
  });

  it.each([
    'fetch_failed',
    'extract_failed',
    'blocked',
    'source_excluded',
    'uncited_claim_stripped',
    'uncited_claim_flagged',
    'search_failed',
    'other',
  ] as const)('treats a %s notice as disclosure, not a shortfall', (kind) => {
    expect(isShortfallNotice({ kind })).toBe(false);
  });

  it('treats limited evidence as a shortfall', () => {
    expect(isShortfallNotice({ kind: 'limited_evidence' })).toBe(true);
  });
});

describe('describeOutcome', () => {
  it('gives a run that is simply done no reason', () => {
    expect(describeOutcome({ outcome: 'fulfilled', message: 'ignored' })).toBeNull();
  });

  it('says you stopped an aborted run', () => {
    expect(describeOutcome({ outcome: 'aborted' })).toBe('You stopped the run.');
  });

  it('says what a handoff waits on, else that it needs input', () => {
    expect(describeOutcome({ outcome: 'handoff', blocker: 'sign in to the bank' })).toBe(
      'Sign in to the bank.',
    );
    expect(describeOutcome({ outcome: 'handoff' })).toBe('It needs your input to continue.');
  });

  it('explains a partial run by its first shortfall and counts the rest', () => {
    expect(
      describeOutcome({
        outcome: 'partial',
        shortfalls: ['Only 2 sources were readable.', 'Budget ran out.'],
      }),
    ).toBe('Only 2 sources were readable (+1 more).');
    expect(describeOutcome({ outcome: 'partial', shortfalls: ['only one source'] })).toBe(
      'Only one source.',
    );
  });

  it('falls back to the termination reason, then a plain default, for a partial run', () => {
    expect(describeOutcome({ outcome: 'partial', terminationReason: 'tool-budget' })).toBe(
      'Used up its tool budget.',
    );
    expect(describeOutcome({ outcome: 'partial' })).toBe(
      'The result is missing part of what was asked.',
    );
  });

  it('says a run was interrupted, whichever outcome its evidence gave', () => {
    expect(describeOutcome({ outcome: 'partial', interrupted: true })).toBe(
      'Interrupted after saving part of the result.',
    );
    expect(describeOutcome({ outcome: 'failed', terminationReason: 'owner_lost' })).toBe(
      'Interrupted: Yantra stopped before the run finished.',
    );
  });

  it('prefers the recorded error message for a failed run', () => {
    expect(
      describeOutcome({
        outcome: 'failed',
        failureClass: 'network_error',
        message: 'No credentials for anthropic',
      }),
    ).toBe('No credentials for anthropic.');
  });

  it('words a specific failure class over a termination reason', () => {
    expect(
      describeOutcome({
        outcome: 'failed',
        failureClass: 'navigation_timeout',
        terminationReason: 'stalled',
      }),
    ).toBe('A page took too long to load.');
  });

  it('lets a termination reason beat the catch-all unexpected class', () => {
    expect(
      describeOutcome({
        outcome: 'failed',
        failureClass: 'unexpected',
        terminationReason: 'provider_failed',
      }),
    ).toBe('The model provider failed.');
    expect(describeOutcome({ outcome: 'failed', failureClass: 'unexpected' })).toBe(
      'An unexpected error stopped the run.',
    );
  });

  it('says nothing usable was saved when a failed run recorded nothing', () => {
    expect(describeOutcome({ outcome: 'failed' })).toBe('Nothing usable was saved.');
    expect(describeOutcome({ outcome: 'failed', message: '   ' })).toBe(
      'Nothing usable was saved.',
    );
  });

  it('keeps a recorded error in its own case', () => {
    expect(
      describeOutcome({ outcome: 'failed', message: 'getaddrinfo ENOTFOUND api.example.test' }),
    ).toBe('getaddrinfo ENOTFOUND api.example.test.');
  });

  it('keeps a reason to one line and caps its length', () => {
    const reason = describeOutcome({ outcome: 'failed', message: `line one\n${'x'.repeat(500)}` });
    expect(reason).not.toContain('\n');
    expect(reason!.length).toBeLessThanOrEqual(OUTCOME_REASON_MAX);
    expect(reason!.endsWith('…')).toBe(true);
  });
});
