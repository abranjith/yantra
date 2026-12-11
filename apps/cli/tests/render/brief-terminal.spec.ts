import { canonicalBrief, makeBrief, makeSource } from '@yantra/test-helpers';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { renderBriefTerminal, type BriefDetailLevel } from '../../src/render/brief-terminal.js';

const ESC = String.fromCharCode(0x1b);
const CSI = String.fromCharCode(0x9b);
// Built via char code so this source file stays free of literal escape bytes.
const ANSI_PATTERN = new RegExp(`${ESC}\\[[0-9;]*[A-Za-z]`, 'gu');
const stripAnsi = (value: string): string => value.replace(ANSI_PATTERN, '');

const DETAIL_LEVELS: readonly BriefDetailLevel[] = ['overview', 'standard', 'full'];

describe('@no-llm attributed terminal Brief', () => {
  const brief = makeBrief({
    title: 'Attributed results',
    overview: 'Listing details',
    key_findings: [],
    constraints: [{ name: 'drivetrain', value: 'AWD', status: 'verified', citations: [1] }],
    facets: { comparison: { columns: ['Price'], rows: [[100]], row_citations: [[1]] } },
    sources: [makeSource(1, { cited: true }), makeSource(2, { cited: false })],
  });
  it('renders every additive field', () => {
    const output = renderBriefTerminal(brief, { detail: 'full', noColor: true });
    expect(output).toContain('Conditions: drivetrain = AWD ✓ verified [1]');
    expect(output).toContain('Src');
    expect(output).toContain('Also consulted');
    expect(output).toMatchSnapshot();
  });
  it('keeps conditions visible and consulted pages hidden at overview', () => {
    const output = renderBriefTerminal(brief, { detail: 'overview', noColor: true });
    expect(output).toContain('Conditions:');
    expect(output).not.toContain('Also consulted');
    expect(output).not.toContain('[2]');
  });
});

describe('@no-llm terminal Brief requirements (FEAT-054)', () => {
  it('shows each requirement with its status, and an unmet item with its reason', () => {
    const brief = makeBrief({
      title: 'Form',
      key_findings: [],
      requirements: [
        {
          id: 'deliverable',
          label: 'actions of the form',
          status: 'met',
          reason: null,
          declared_in: null,
        },
        {
          id: 'artifact:screenshot:viewport',
          label: 'viewport screenshot',
          status: 'unmet',
          reason: 'not captured',
          declared_in: 1,
        },
      ],
    });
    const output = renderBriefTerminal(brief, { detail: 'overview', noColor: true });
    expect(output).toContain(
      'Requirements: ✓ actions of the form · ✗ viewport screenshot (not captured)',
    );
  });

  it('adds nothing for a Brief without requirements', () => {
    const output = renderBriefTerminal(makeBrief(), { detail: 'full', noColor: true });
    expect(output).not.toContain('Requirements:');
  });
});

/** ANSI-free string generator (valid Briefs never contain escape bytes). */
const safeStr = (minLength: number, maxLength: number): fc.Arbitrary<string> =>
  fc
    .string({ minLength, maxLength })
    .filter((value) => !value.includes(ESC) && !value.includes(CSI));

/** A compact valid-Brief arbitrary for the no-color invariant (one source). */
const briefArb = fc
  .record({
    title: safeStr(1, 30),
    overview: safeStr(0, 120),
    findings: fc.array(fc.record({ text: safeStr(1, 50), editorial: fc.boolean() }), {
      maxLength: 5,
    }),
    sections: fc.array(fc.record({ heading: safeStr(1, 20), body: safeStr(0, 80) }), {
      maxLength: 3,
    }),
    comparison: fc.option(fc.array(safeStr(1, 8), { minLength: 1, maxLength: 3 }), { nil: null }),
    notices: fc.array(fc.record({ source: safeStr(0, 15), reason: safeStr(1, 30) }), {
      maxLength: 3,
    }),
  })
  .map((spec) =>
    makeBrief({
      title: spec.title,
      overview: spec.overview,
      key_findings: spec.findings.map((finding) => ({
        text: finding.text,
        citations: finding.editorial ? [] : [1],
        editorial: finding.editorial,
        facet: null,
        children: [],
      })),
      sections: spec.sections.map((section) => ({
        heading: section.heading,
        body_md: section.body,
        citations: [1],
      })),
      facets:
        spec.comparison === null
          ? null
          : { comparison: { columns: spec.comparison, rows: [spec.comparison.map(() => 'x')] } },
      notices: spec.notices.map((notice) => ({
        source: notice.source,
        reason: notice.reason,
        kind: 'other' as const,
      })),
      sources: [makeSource(1)],
    }),
  );

describe('@no-llm renderBriefTerminal', () => {
  for (const detail of DETAIL_LEVELS) {
    for (const noColor of [false, true]) {
      it(`renders the canonical Brief at detail=${detail} noColor=${noColor}`, () => {
        const out = renderBriefTerminal(canonicalBrief, { detail, noColor, width: 80 });
        expect(out).toMatchSnapshot();
      });
    }
  }

  it('emits ANSI color in color mode', () => {
    const out = renderBriefTerminal(canonicalBrief, { detail: 'standard', noColor: false });
    expect(out.includes(ESC)).toBe(true);
  });

  // cli-table3's own `style.head` colors through `@colors/colors`, which checks
  // the TTY itself: off a terminal (CI, a pipe) color mode lost the header
  // color. The renderer's leveled chalk must color each label instead.
  it.each(['standard', 'full'] as const)(
    'colors every comparison header with the renderer’s own cyan at detail=%s',
    (detail) => {
      const out = renderBriefTerminal(canonicalBrief, { detail, noColor: false, width: 80 });
      for (const label of ['Retailer', 'Price', 'In stock']) {
        expect(out).toContain(`${ESC}[36m${label}${ESC}[39m`);
      }
      const header = out.split('\n').find((line) => line.includes('Retailer'))!;
      expect(stripAnsi(header)).toMatch(/^│ Retailer +│ Price +│ In stock +│$/u);
    },
  );

  it('leaves comparison headers uncolored under noColor', () => {
    const out = renderBriefTerminal(canonicalBrief, { detail: 'full', noColor: true, width: 80 });
    const header = out.split('\n').find((line) => line.includes('Retailer'))!;
    expect(header.includes(ESC)).toBe(false);
  });

  it('honors the overview detail contract (no findings, notices, or sections)', () => {
    const out = stripAnsi(
      renderBriefTerminal(canonicalBrief, { detail: 'overview', noColor: true }),
    );
    expect(out).not.toContain('Key Findings');
    expect(out).not.toContain('Comparison');
    expect(out).not.toContain('Notices');
    expect(out).not.toContain('Price & availability');
    // Overview always shows the title and the sources.
    expect(out).toContain('Cheapest Sony WH-1000XM5 today');
    expect(out).toContain('Sources');
  });

  it('adds sections and per-source lines only at full detail', () => {
    const standard = stripAnsi(
      renderBriefTerminal(canonicalBrief, { detail: 'standard', noColor: true }),
    );
    const full = stripAnsi(renderBriefTerminal(canonicalBrief, { detail: 'full', noColor: true }));

    expect(standard).not.toContain('Price & availability');
    expect(standard).not.toContain('https://www.amazon.com/sony-wh-1000xm5');
    expect(full).toContain('Price & availability');
    expect(full).toContain('https://www.amazon.com/sony-wh-1000xm5');
  });

  it('drops the editorial marker and glyph when every finding is editorial', () => {
    // Agentic Briefs publish every finding as uncited commentary; marking each
    // one puts an identical badge on the whole list.
    const brief = makeBrief({
      key_findings: [
        { text: 'Cheapest overall: $116 total.', citations: [], editorial: true, facet: null },
        { text: 'Free cancellation on most.', citations: [], editorial: true, facet: null },
      ],
    });
    const out = stripAnsi(renderBriefTerminal(brief, { detail: 'standard', noColor: true }));

    expect(out).toContain('• Cheapest overall: $116 total.');
    expect(out).not.toContain('(editorial)');
    expect(out).not.toContain('◦');
  });

  it('keeps the editorial marker when a cited finding makes it meaningful', () => {
    const brief = makeBrief({
      key_findings: [
        { text: 'Priced at $328.', citations: [1], editorial: false, facet: null },
        { text: 'Buying now is reasonable.', citations: [], editorial: true, facet: null },
      ],
    });
    const out = stripAnsi(renderBriefTerminal(brief, { detail: 'standard', noColor: true }));

    expect(out).toContain('◦ Buying now is reasonable. (editorial)');
    expect(out).toContain('• Priced at $328.');
  });

  it('degrades gracefully when findings, sections, and facets are empty', () => {
    const brief = makeBrief({ key_findings: [], sections: [], facets: null, notices: [] });
    const out = stripAnsi(renderBriefTerminal(brief, { detail: 'full', noColor: true }));

    expect(out).toContain('Test Brief');
    expect(out).not.toContain('Key Findings');
    expect(out).not.toContain('Comparison');
    expect(out).toContain('Sources');
  });

  it('keeps the comparison table within a narrow 60-column width', () => {
    const out = renderBriefTerminal(canonicalBrief, {
      detail: 'standard',
      noColor: true,
      width: 60,
    });
    const tableBorder = /[┌┐└┘├┤┬┴┼│─]/u;
    const tableLines = out.split('\n').filter((line) => tableBorder.test(line));

    expect(tableLines.length).toBeGreaterThan(0);
    for (const line of tableLines) {
      expect(line.length).toBeLessThanOrEqual(60);
    }
  });

  it('aligns a section key-figures table as plain terminal columns', () => {
    const brief = makeBrief({
      sections: [
        {
          heading: 'Key facts',
          body_md:
            '| Figure | Context | Sources |\n| --- | --- | --- |\n| 48 teams | Expanded field | [1] |\n| 16 cities | Host locations | [1] |',
          citations: [1],
        },
      ],
    });
    const out = renderBriefTerminal(brief, { detail: 'full', noColor: true });
    expect(out).toMatch(/Figure\s+Context\s+Sources/u);
    expect(out).toMatch(/48 teams\s+Expanded field\s+\[1\]/u);
    expect(out).not.toContain('| --- |');
  });

  it('emits zero ANSI escape bytes under noColor for any Brief and detail', () => {
    fc.assert(
      fc.property(briefArb, fc.constantFrom(...DETAIL_LEVELS), (brief, detail) => {
        const out = renderBriefTerminal(brief, { detail, noColor: true });
        expect(out.includes(ESC)).toBe(false);
        expect(out.includes(CSI)).toBe(false);
      }),
      { numRuns: 300 },
    );
  });
});
