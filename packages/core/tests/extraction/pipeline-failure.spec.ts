// @no-llm
/** The failure fields a failed ask/research manifest records. */

import { describe, expect, it } from 'vitest';

import { FAILURE_REASON_MAX, failureFields } from '../../src/extraction/pipeline-failure.js';

describe('failureFields', () => {
  it('records the failure class and the error message', () => {
    expect(
      failureFields({ failureClass: 'network_error', error: new Error('getaddrinfo ENOTFOUND') }),
    ).toEqual({ failure_class: 'network_error', failure_reason: 'getaddrinfo ENOTFOUND' });
  });

  it('records a thrown non-Error as text', () => {
    expect(failureFields({ failureClass: 'unexpected', error: 'boom' }).failure_reason).toBe(
      'boom',
    );
  });

  it('keeps the reason on one line without control characters', () => {
    const { failure_reason } = failureFields({
      failureClass: 'unexpected',
      error: new Error('line one\n\tline\u0007 two  '),
    });
    expect(failure_reason).toBe('line one line two');
  });

  it('caps the reason length', () => {
    const { failure_reason } = failureFields({
      failureClass: 'unexpected',
      error: new Error('x'.repeat(FAILURE_REASON_MAX + 50)),
    });
    expect(failure_reason).toHaveLength(FAILURE_REASON_MAX);
    expect(failure_reason.endsWith('…')).toBe(true);
  });
});
