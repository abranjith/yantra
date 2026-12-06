/**
 * The Run result laid out as Interface Study 02 `Run-result` draws it
 * (FEAT-073 TASK-007): the first citation shown on load without taking
 * focus, selectable source rows, Also consulted collapsed, and the header's
 * mono line.
 */

import { screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { Brief } from '@yantra/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { firstCitation, indexBrief } from '../../../src/features/run-result/EvidenceProvider.js';
import { EVIDENCE_HINT } from '../../../src/features/run-result/EvidenceSide.js';
import { metaLine } from '../../../src/routes/runs.$runId.js';
import { expectNoAxeViolations } from '../../support/axe.js';
import { brief, briefView, runView, source } from '../../support/briefs.js';
import { FakeRpc, renderAt } from '../../support/fake-rpc.js';
import {
  installIntersectionObserver,
  resetIntersectionObservers,
} from '../../support/intersection-observer.js';
import { useFixedLayout } from '../../support/layout.js';

useFixedLayout(1440, 900);

beforeEach(() => {
  installIntersectionObserver();
});

afterEach(() => {
  resetIntersectionObservers();
});

async function open(value: Brief) {
  const rpc = new FakeRpc().answer('read.run_result', briefView(value));
  const rendered = await renderAt(`/runs/${briefView(value).run_id}`, rpc);
  await screen.findByRole('navigation', { name: 'Breadcrumb' });
  return rendered;
}

function pane(): HTMLElement {
  return screen.getByRole('complementary', { name: 'Evidence' });
}

function consultedBrief(): Brief {
  return brief({
    sources: [
      source(1, { cited: true }),
      source(2, { cited: true }),
      source(3, { cited: false, host: 'c.example' }),
      source(4, { cited: false, host: 'd.example' }),
    ],
  });
}

describe('@no-llm first citation', () => {
  it('starts at the overview’s first number when there are no conditions', () => {
    const value = brief({ overview: 'Cheapest is the Trail X [2], then the City 2 [1].' });
    expect(firstCitation(value, indexBrief(value))).toEqual({ kind: 'source', n: 2 });
  });

  it('prefers the first condition’s citation', () => {
    const value = brief({
      constraints: [{ name: 'Price', value: 'under $2,500', status: 'verified', citations: [2] }],
    });
    expect(firstCitation(value, indexBrief(value))).toEqual({ kind: 'source', n: 2 });
  });

  it('falls back to the findings, and is null when nothing is cited', () => {
    const findings = brief({ overview: 'No numbers here.' });
    expect(firstCitation(findings, indexBrief(findings))).toEqual({ kind: 'source', n: 1 });

    const none = brief({
      overview: 'No numbers here.',
      key_findings: [],
      sources: [],
    });
    expect(firstCitation(none, indexBrief(none))).toBeNull();
  });
});

describe('@no-llm the Run result layout', () => {
  it('shows the first citation on load without taking focus', async () => {
    await open(brief());

    expect(within(pane()).getByRole('heading', { name: 'Source 1' })).toBeDefined();
    expect(document.activeElement?.tagName).not.toBe('H2');
    expect(screen.getByRole('heading', { name: 'Evidence' })).toBeDefined();
    expect(screen.getByText(EVIDENCE_HINT)).toBeDefined();
    expect(within(pane()).getByRole('region', { name: 'Supports' })).toBeDefined();
  });

  it('has no tabs; the document sits on a card beside the evidence', async () => {
    const { container } = await open(brief());

    expect(screen.queryByRole('tablist')).toBeNull();
    const card = container.querySelector('[data-part="document-card"]');
    expect(card?.querySelector('[data-document="brief"]')).not.toBeNull();
    expect(container.querySelector('[data-part="evidence-side"]')).not.toBeNull();
  });

  it('a source row shows its evidence, pressed while shown, and moves focus there', async () => {
    await open(brief());
    const row = document.querySelector('[data-source="2"] button[aria-pressed]')!;
    expect(row.getAttribute('aria-pressed')).toBe('false');

    await userEvent.click(row);

    expect(within(pane()).getByRole('heading', { name: 'Source 2' })).toBeDefined();
    expect(row.getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement?.textContent).toBe('Source 2');
    expect(
      document
        .querySelector('[data-source="1"] button[aria-pressed]')
        ?.getAttribute('aria-pressed'),
    ).toBe('false');
  });

  it('collapses Also consulted under one line that counts the pages', async () => {
    await open(consultedBrief());
    const trigger = screen.getByRole('button', {
      name: 'Also consulted · 2 pages that were read but not cited',
    });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    await userEvent.click(trigger);

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const consulted = document.querySelector('[data-part="also-consulted"]')!;
    expect(within(consulted as HTMLElement).getByText('d.example')).toBeDefined();
  });

  it('hides the evidence column when the document cites nothing', async () => {
    const { container } = await open(
      brief({ overview: 'No numbers here.', key_findings: [], sources: [] }),
    );

    expect(container.querySelector('[data-part="evidence-side"]')).toBeNull();
  });

  it('has no axe violations', async () => {
    const { container } = await open(consultedBrief());

    await expectNoAxeViolations(container);
  });
});

describe('@no-llm header meta line', () => {
  it('joins when, how long and the cost', () => {
    const line = metaLine(briefView(brief()));
    expect(line.split(' · ')).toHaveLength(3);
    expect(line).toMatch(/ · 1 min · \$/u);
  });

  it('leaves out what the run did not record', () => {
    const line = metaLine(runView({ duration_ms: null, document: { kind: 'none' } }));
    expect(line).not.toContain(' · ');
  });
});
