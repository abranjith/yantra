import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SegmentedControl, segmentStyles } from '../../src/primitives/RadioGroup.js';
import { expectNoAxeViolations } from '../support/axe.js';

const MODES = [
  { id: 'ask', label: 'Ask' },
  { id: 'research', label: 'Research' },
  { id: 'do', label: 'Do' },
  { id: 'run', label: 'Run', isDisabled: true },
];

function Modes({ onChange }: { readonly onChange?: (value: string) => void }) {
  const [value, setValue] = useState<string>('ask');
  return (
    <SegmentedControl
      aria-label="How Yantra should work"
      voice="label"
      options={MODES}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
    />
  );
}

describe('@no-llm Drshya SegmentedControl', () => {
  it('is a labelled radio group with one radio per segment', () => {
    render(<Modes />);

    const group = screen.getByRole('radiogroup', { name: 'How Yantra should work' });
    expect(group.getAttribute('aria-orientation')).toBe('horizontal');
    expect(screen.getAllByRole('radio').map((radio) => radio.getAttribute('value'))).toEqual([
      'ask',
      'research',
      'do',
      'run',
    ]);
  });

  it('announces the selection through the checked radio', () => {
    render(<Modes />);

    expect((screen.getByRole('radio', { name: 'Ask' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('radio', { name: 'Research' }) as HTMLInputElement).checked).toBe(
      false,
    );
  });

  it('moves the selection with the arrow keys', async () => {
    const onChange = vi.fn();
    render(<Modes onChange={onChange} />);

    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Ask' }));
    await userEvent.keyboard('{ArrowRight}');

    expect(onChange).toHaveBeenLastCalledWith('research');
    expect((screen.getByRole('radio', { name: 'Research' }) as HTMLInputElement).checked).toBe(
      true,
    );
  });

  it('selects on click and skips a disabled segment', async () => {
    const onChange = vi.fn();
    render(<Modes onChange={onChange} />);

    await userEvent.click(screen.getByText('Do'));
    expect(onChange).toHaveBeenLastCalledWith('do');

    await userEvent.click(screen.getByText('Run'));
    expect(onChange).not.toHaveBeenCalledWith('run');
    expect((screen.getByRole('radio', { name: 'Run' }) as HTMLInputElement).disabled).toBe(true);
  });

  it('marks selection by a ring and a tint, with the voice chosen', () => {
    expect(segmentStyles({ voice: 'label' })).toContain('type-label');
    expect(segmentStyles({ voice: 'body' })).toContain('text-caption');
    expect(segmentStyles()).toContain('selected:ring-accent');
    expect(segmentStyles()).toContain('selected:text-accent-ink');
    expect(segmentStyles()).not.toMatch(/#[0-9a-f]{3,8}|rounded-\[/u);
  });

  it('has no axe violations', async () => {
    const { container } = render(<Modes />);

    await expectNoAxeViolations(container);
  });
});
