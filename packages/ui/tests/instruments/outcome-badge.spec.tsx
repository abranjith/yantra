// @no-llm
/**
 * OutcomeBadge (FEAT-066 TASK-003): one word per outcome (Done, Partial,
 * Needs you, Failed, Stopped), parity with the `yantra list` outcome segment,
 * displayed states, and signal tone never conveyed by color alone.
 */

import { render } from '@testing-library/react';
import {
  OUTCOME_LABELS as PROTOCOL_OUTCOME_LABELS,
  OUTCOME_ORDER as PROTOCOL_OUTCOME_ORDER,
} from '@yantra/protocol';
import { describe, expect, it } from 'vitest';

// The CLI's own formatter: the badge must word every outcome exactly as it does.
import { listOutcomeSegment } from '../../../../apps/cli/src/render/list-outcome.js';
import {
  DISPLAYED_STATE_LABELS,
  OUTCOME_LABELS,
  OUTCOME_ORDER,
  OutcomeBadge,
  outcomeLabel,
} from '../../src/instruments/OutcomeBadge.js';
import { expectNoAxeViolations } from '../support/axe.js';

function parts(container: HTMLElement) {
  const outcome = container.querySelector('[data-part="outcome"]');
  return {
    outcome,
    text: outcome?.querySelector('[data-part="text"]')?.textContent ?? null,
  };
}

describe('OutcomeBadge', () => {
  it('words outcomes exactly as protocol does', () => {
    expect(OUTCOME_LABELS).toEqual(PROTOCOL_OUTCOME_LABELS);
    expect(OUTCOME_ORDER).toEqual(PROTOCOL_OUTCOME_ORDER);
  });

  it.each([
    ['fulfilled', 'Done'],
    ['partial', 'Partial'],
    ['handoff', 'Needs you'],
    ['failed', 'Failed'],
    ['aborted', 'Stopped'],
  ] as const)('shows the %s outcome as %j', (outcome, label) => {
    const { container } = render(<OutcomeBadge status="succeeded" taskOutcome={outcome} />);
    expect(parts(container).text).toBe(label);
    expect(parts(container).outcome?.getAttribute('data-outcome')).toBe(outcome);
  });

  it('never shows the status word beside an outcome', () => {
    const { container } = render(<OutcomeBadge status="failed" taskOutcome="partial" />);
    expect(parts(container).text).toBe('Partial');
  });

  it.each(OUTCOME_ORDER)('words the %s outcome exactly as yantra list does', (outcome) => {
    const { container } = render(<OutcomeBadge status="succeeded" taskOutcome={outcome} />);
    expect(parts(container).text).toBe(
      listOutcomeSegment({ status: 'succeeded', taskOutcome: outcome }),
    );
  });

  it('capitalizes the status word of a run with no outcome', () => {
    expect(outcomeLabel({ status: 'running' })).toBe('Running');
    expect(outcomeLabel({})).toBe('Unknown');
  });

  it('draws a single badge with no separate execution-state chip', () => {
    const { container } = render(<OutcomeBadge status="failed" taskOutcome="failed" />);
    expect(container.querySelectorAll('[data-part="outcome"]')).toHaveLength(1);
    expect(container.querySelector('[data-part="execution-state"]')).toBeNull();
  });

  it.each(Object.entries(DISPLAYED_STATE_LABELS))(
    'shows the displayed state %s as %j, capitalized',
    (state, label) => {
      const { container } = render(
        <OutcomeBadge
          status="running"
          displayedState={state as keyof typeof DISPLAYED_STATE_LABELS}
        />,
      );
      expect(parts(container).text?.toLowerCase()).toBe(label);
      expect(parts(container).text?.charAt(0)).toBe(label.charAt(0).toUpperCase());
    },
  );

  it('never says running for a run whose owner cannot be verified', () => {
    const { container } = render(<OutcomeBadge status="running" displayedState="unknown_owner" />);
    expect(parts(container).text).toBe('Status unknown');
  });

  it('lets a displayed state win over a recorded outcome', () => {
    const { container } = render(
      <OutcomeBadge status="running" taskOutcome="fulfilled" displayedState="running" />,
    );
    expect(parts(container).text).toBe('Running');
  });

  it.each([
    ['fulfilled', 'fulfilled', 'text-signal-fulfilled-ink', 'Done'],
    ['partial', 'caution', 'text-signal-partial-ink', 'Partial'],
    ['handoff', 'attention', 'text-signal-needs-you-ink', 'Needs you'],
    ['failed', 'failed', 'text-signal-failed-ink', 'Failed'],
    ['aborted', 'neutral', 'text-ink-2', 'Stopped'],
  ] as const)('gives %s the %s tone with an icon and text', (word, tone, className, label) => {
    const { container } = render(<OutcomeBadge taskOutcome={word} />);
    const outcome = parts(container).outcome!;
    expect(outcome.getAttribute('data-tone')).toBe(tone);
    expect(outcome.className).toContain(className);
    expect(outcome.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(outcome.textContent).toContain(label);
  });

  it('draws a handoff in the needs-you signal with the unchanged hand glyph', () => {
    const { container } = render(<OutcomeBadge status="paused" taskOutcome="handoff" />);
    const outcome = parts(container).outcome!;

    expect(outcome.className).toContain('border-signal-needs-you');
    expect(outcome.className).not.toMatch(/signal-partial/u);
    expect(outcome.querySelector('svg use')?.getAttribute('href') ?? outcome.innerHTML).toMatch(
      /handoff/u,
    );
  });

  it('keeps partial in the partial signal', () => {
    const { container } = render(<OutcomeBadge taskOutcome="partial" />);

    expect(parts(container).outcome!.className).toContain('border-signal-partial');
  });

  it('applies className to the badge itself', () => {
    const { container } = render(<OutcomeBadge taskOutcome="failed" className="vt-run-outcome" />);
    expect(parts(container).outcome!.className).toContain('vt-run-outcome');
  });

  it('uses semantic utilities only', () => {
    const { container } = render(<OutcomeBadge status="failed" taskOutcome="failed" />);
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|oklch\(/iu);
  });

  it('has no axe violations', async () => {
    const { container } = render(
      <div>
        <OutcomeBadge taskOutcome="fulfilled" />
        <OutcomeBadge taskOutcome="failed" />
        <OutcomeBadge status="running" displayedState="waiting_for_you" />
      </div>,
    );
    await expectNoAxeViolations(container);
  });
});
