/**
 * Text in a conformance capture that changes from run to run or day to day
 * without the UI changing (FEAT-073 review REV-002). The seed dates its runs
 * from today, the sandbox home and the host PID are new each run, and the
 * runner's Chrome updates. The harness paints every match transparent before
 * the screenshot, so the Linux baselines stay valid.
 *
 * Each pattern is generic: nothing here names a screen.
 */

export const VOLATILE_TEXT_PATTERNS: readonly RegExp[] = [
  // Run-id timestamps: 20261208T140200Z.
  /\b\d{8}T\d{6}Z\b/gu,
  // ISO timestamps: 2026-12-08T15:28:48.135Z.
  /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z\b/gu,
  // Clock times: 03:36 PM, 2:03 PM.
  /\b\d{1,2}:\d{2}(?::\d{2})?\s?[AP]M\b/gu,
  // Dates: Dec 8, 2026.
  /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}, \d{4}\b/gu,
  // Live elapsed time: 4m 41s, 1h 2m 3s.
  /\b(?:\d+h )?\d+m \d+s\b/gu,
  // Relative times: 38 seconds ago.
  /\b\d+ (?:second|minute|hour|day)s? ago\b/gu,
  // Four-part browser versions: 158.0.8127.88.
  /\b\d+\.\d+\.\d+\.\d+\b/gu,
];

/** A run-specific literal (a path, a PID) as a pattern that matches it whole. */
export function literalPattern(literal: string): RegExp {
  const escaped = literal.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  return new RegExp(`(?<![\\w-])${escaped}(?!\\w)`, 'gu');
}

/** The patterns for one run: the generic ones and each non-empty literal. */
export function volatilePatterns(literals: readonly string[]): RegExp[] {
  return [
    ...VOLATILE_TEXT_PATTERNS,
    ...literals.filter((literal) => literal.length > 0).map(literalPattern),
  ];
}

/**
 * The `[start, end)` spans of `text` that `patterns` match, in text order.
 * The page runs the same `matchAll` over each text node.
 */
export function volatileSpans(
  text: string,
  patterns: readonly RegExp[],
): (readonly [number, number])[] {
  const spans: (readonly [number, number])[] = [];
  for (const pattern of patterns) {
    for (const match of text.matchAll(new RegExp(pattern.source, 'gu'))) {
      spans.push([match.index, match.index + match[0].length]);
    }
  }
  return spans.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}
