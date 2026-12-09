import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { expectNoAxeViolations } from '../../support/axe.js';
import { chip, modelHost, renderComposer, twinText } from '../../support/model-host.js';

function highlighted(): string[] {
  return [...document.querySelectorAll('[data-part="changed-flag"]')].map(
    (node) => node.textContent ?? '',
  );
}

async function choose(name: RegExp): Promise<void> {
  await userEvent.click(await chip());
  const menu = await screen.findByRole('menu', { name: /^Model for this run/u });
  await userEvent.click(within(menu).getByRole('menuitemradio', { name }));
}

describe('@no-llm composer: model choice (FEAT-074)', () => {
  it('names the model that applies when nothing is set', async () => {
    renderComposer(modelHost());

    const trigger = await chip('Model for this run: claude-haiku-4-5');

    expect(trigger.textContent).toContain('claude-haiku-4-5');
    expect(trigger.getAttribute('data-set-here')).toBeNull();
  });

  it('lists every registered model with its facts, No AI, and Add a model', async () => {
    renderComposer(modelHost());
    await chip('Model for this run: claude-haiku-4-5');

    await userEvent.click(await chip());
    const menu = await screen.findByRole('menu', { name: /^Model for this run/u });

    const radios = within(menu).getAllByRole('menuitemradio');
    expect(radios.map((item) => item.textContent)).toEqual([
      'claude-haiku-4-5anthropic · your default',
      'claude-sonnet-4-5anthropic',
      'llama3.1:8bollama · no key saved',
      'No AISearch and extract only, no model',
    ]);
    expect(radios[0]?.getAttribute('aria-checked')).toBe('true');
    expect(
      within(menu).getByRole('menuitem', { name: /Add a model in Settings › Models/u }),
    ).toBeDefined();
  });

  it('puts the chosen model in the twin, highlighted, and sets the chip here', async () => {
    renderComposer(modelHost());
    await chip('Model for this run: claude-haiku-4-5');

    await choose(/^claude-sonnet-4-5/u);

    await waitFor(() => {
      expect(twinText()).toContain('--provider anthropic --model claude-sonnet-4-5');
    });
    expect(highlighted()).toEqual(['--provider anthropic', '--model claude-sonnet-4-5']);
    const trigger = await chip('Model for this run: claude-sonnet-4-5');
    expect(trigger.getAttribute('data-set-here')).toBe('true');
    expect(trigger.className).toContain('text-accent-ink');
  });

  it('removes the flags when the default is chosen again', async () => {
    renderComposer(modelHost());
    await chip('Model for this run: claude-haiku-4-5');
    await choose(/^claude-sonnet-4-5/u);
    await waitFor(() => {
      expect(twinText()).toContain('--model');
    });

    await choose(/^claude-haiku-4-5/u);

    await waitFor(() => {
      expect(twinText()).not.toContain('--model');
    });
    expect(twinText()).not.toContain('--provider');
    expect(
      (await chip('Model for this run: claude-haiku-4-5')).getAttribute('data-set-here'),
    ).toBeNull();
  });

  it('No AI puts --no-llm in the twin and hides the model-only drawer rows', async () => {
    renderComposer(modelHost());
    await chip('Model for this run: claude-haiku-4-5');
    await userEvent.click(screen.getByRole('button', { name: /^Options/u }));
    await waitFor(() => {
      expect(document.querySelector('[data-field="--thinking"]')).not.toBeNull();
    });

    await choose(/^No AI/u);

    await waitFor(() => {
      expect(twinText()).toContain('--no-llm');
    });
    expect(await chip('Model for this run: No AI')).toBeDefined();
    await waitFor(() => {
      expect(document.querySelector('[data-field="--thinking"]')).toBeNull();
    });
  });

  it('is fully keyboard-operable', async () => {
    renderComposer(modelHost());
    const trigger = await chip('Model for this run: claude-haiku-4-5');
    trigger.focus();

    await userEvent.keyboard('{Enter}');
    const menu = await screen.findByRole('menu', { name: /^Model for this run/u });
    // Focus starts on the first item; Down moves to the second model.
    await waitFor(() => {
      expect(menu.contains(document.activeElement)).toBe(true);
    });
    await userEvent.keyboard('{ArrowDown}{Enter}');

    await waitFor(() => {
      expect(twinText()).toContain('--model claude-sonnet-4-5');
    });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('Escape closes the menu without choosing', async () => {
    renderComposer(modelHost());
    (await chip('Model for this run: claude-haiku-4-5')).focus();

    await userEvent.keyboard('{Enter}');
    await screen.findByRole('menu');
    await userEvent.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
    expect(twinText()).not.toContain('--model');
  });

  it('has no axe violations with the menu open', async () => {
    const { container } = renderComposer(modelHost());
    await userEvent.click(await chip('Model for this run: claude-haiku-4-5'));
    await screen.findByRole('menu');

    await expectNoAxeViolations(container.ownerDocument.body);
  });
});
