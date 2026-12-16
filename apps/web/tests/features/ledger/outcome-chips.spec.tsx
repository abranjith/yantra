/**
 * The Ledger's outcome chips (FEAT-073 TASK-006).
 */

import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  OUTCOME_CHIPS,
  OutcomeChips,
  includedOutcomes,
  outcomeParam,
} from '../../../src/features/ledger/OutcomeChips.js';
import { expectNoAxeViolations } from '../../support/axe.js';

function Harness({
  initial,
  onChange,
}: {
  readonly initial?: string;
  readonly onChange?: (next: string | undefined) => void;
}) {
  const [value, setValue] = useState<string | undefined>(initial);
  return (
    <OutcomeChips
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
    />
  );
}

function pressed(label: string): string | null {
  return screen.getByRole('button', { name: label }).getAttribute('aria-pressed');
}

describe('@no-llm outcome chips', () => {
  it('names the five outcomes in the shared words, with no unknown chip', () => {
    expect(OUTCOME_CHIPS.map((chip) => chip.label)).toEqual([
      'Done',
      'Partial',
      'Needs you',
      'Failed',
      'Stopped',
    ]);
  });

  it('starts with every outcome on', () => {
    render(<Harness />);

    for (const chip of OUTCOME_CHIPS) expect(pressed(chip.label)).toBe('true');
    expect(screen.getByRole('group', { name: 'Outcome' })).toBeDefined();
  });

  it('writes the included outcomes when one is turned off', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    await userEvent.click(screen.getByRole('button', { name: 'Failed' }));

    expect(onChange).toHaveBeenLastCalledWith('fulfilled,partial,handoff,aborted');
    expect(pressed('Failed')).toBe('false');
  });

  it('removes the param once every outcome is on again', async () => {
    const onChange = vi.fn();
    render(<Harness initial="fulfilled,partial,handoff,aborted" onChange={onChange} />);

    await userEvent.click(screen.getByRole('button', { name: 'Failed' }));

    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });

  it('never turns the last outcome off', async () => {
    const onChange = vi.fn();
    render(<Harness initial="failed" onChange={onChange} />);

    await userEvent.click(screen.getByRole('button', { name: 'Failed' }));

    expect(onChange).not.toHaveBeenCalled();
    expect(pressed('Failed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Failed' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
  });

  it('draws a different dot shape for every outcome, not color alone', () => {
    const shapes = OUTCOME_CHIPS.map((chip) =>
      chip.dot
        .split(/\s+/u)
        .filter((name) => !name.startsWith('bg-') && !name.startsWith('border-ink'))
        .sort()
        .join(' '),
    );

    expect(new Set(shapes).size).toBe(OUTCOME_CHIPS.length);
    render(<Harness />);
    for (const chip of OUTCOME_CHIPS) {
      const dot = screen
        .getByRole('button', { name: chip.label })
        .querySelector('[data-part="dot"]');
      expect(dot?.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('reads and writes the param', () => {
    expect(includedOutcomes(undefined).size).toBe(OUTCOME_CHIPS.length);
    expect([...includedOutcomes('failed,handoff')]).toEqual(['failed', 'handoff']);
    expect([...includedOutcomes('failed,unknown')]).toEqual(['failed']);
    expect(includedOutcomes('nonsense').size).toBe(OUTCOME_CHIPS.length);
    expect(outcomeParam(new Set(['failed', 'handoff']))).toBe('handoff,failed');
    expect(outcomeParam(includedOutcomes(undefined))).toBeUndefined();
  });

  it('has no axe violations', async () => {
    const { container } = render(<Harness initial="failed,handoff" />);

    await expectNoAxeViolations(container);
  });
});
