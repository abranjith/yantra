import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { OutcomeBadge } from '../../src/instruments/OutcomeBadge.js';
import { Checkbox } from '../../src/primitives/Checkbox.js';

describe('@no-llm Drshya Checkbox, chip appearance', () => {
  it('is still a checkbox, named by its label', async () => {
    render(<Checkbox appearance="chip">Failed</Checkbox>);
    const box = screen.getByRole('checkbox', { name: 'Failed' });

    await userEvent.click(box);

    expect(box).toHaveProperty('checked', true);
  });

  it('shows a check mark when selected, so selection is not color alone', () => {
    const { container, rerender } = render(<Checkbox appearance="chip">Failed</Checkbox>);
    expect(container.querySelector('svg')).toBeNull();

    rerender(
      <Checkbox appearance="chip" isSelected>
        Failed
      </Checkbox>,
    );

    expect(container.querySelector('svg')).not.toBeNull();
  });
});

describe('@no-llm OutcomeBadge wording', () => {
  it('says the outcome as its label', () => {
    render(<OutcomeBadge status="completed" taskOutcome="fulfilled" />);
    expect(screen.getByText('Done')).toBeTruthy();
  });

  it('falls back to the status word, capitalized, when no outcome was recorded', () => {
    render(<OutcomeBadge status="completed" />);
    expect(screen.getByText('Completed')).toBeTruthy();
  });
});
