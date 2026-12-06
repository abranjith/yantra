/**
 * The Tabs primitive follows the shell's one active-state rule (FEAT-073
 * TASK-002): the selected tab alone gets the Ion underline and the weight.
 */

import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { Tab, TabList, TabPanel, Tabs, tabStyles } from '../../src/primitives/Tabs.js';

function Views() {
  return (
    <Tabs defaultSelectedKey="outline">
      <TabList aria-label="Views">
        <Tab id="outline">Outline</Tab>
        <Tab id="file">File</Tab>
      </TabList>
      <TabPanel id="outline">Outline panel</TabPanel>
      <TabPanel id="file">File panel</TabPanel>
    </Tabs>
  );
}

describe('@no-llm Drshya Tabs active state', () => {
  it('styles selection as an Ion underline plus semibold ink, never a border color', () => {
    const classes = tabStyles();

    expect(classes).toContain('selected:current-underline');
    expect(classes).toContain('selected:font-semibold');
    expect(classes).toContain('selected:text-ink');
    expect(classes).not.toMatch(/border-b-2|selected:border-accent|font-extrabold/u);
  });

  it('applies the selected state to the selected tab only', async () => {
    render(<Views />);

    const outline = screen.getByRole('tab', { name: 'Outline' });
    const file = screen.getByRole('tab', { name: 'File' });
    // The `selected:` variant keys off React Aria's data-selected attribute.
    expect(outline.hasAttribute('data-selected')).toBe(true);
    expect(file.hasAttribute('data-selected')).toBe(false);

    await userEvent.click(file);

    expect(outline.hasAttribute('data-selected')).toBe(false);
    expect(file.hasAttribute('data-selected')).toBe(true);
  });

  it('keeps the class set identical across tabs, so only state differs', () => {
    render(<Views />);

    const [first, second] = screen.getAllByRole('tab');
    expect(first?.className).toBe(second?.className);
  });
});
