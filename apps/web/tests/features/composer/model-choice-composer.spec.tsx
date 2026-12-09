import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ProviderReadiness } from '@yantra/protocol';
import { describe, expect, it, vi } from 'vitest';

import { valuesFromArgv } from '../../../src/features/composer/composer-model.js';
import { CHIP_CLASSES } from '../../../src/features/composer/ModelChoice.js';
import { expectNoAxeViolations } from '../../support/axe.js';
import { chip, MODEL_ROWS, modelHost, renderComposer, twinText } from '../../support/model-host.js';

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

  it('draws at Study 02’s narrow size, set here or not, so Start stays on the row', async () => {
    renderComposer(modelHost());
    const trigger = await chip('Model for this run: claude-haiku-4-5');

    for (const name of CHIP_CLASSES.split(' ')) expect(trigger.classList).toContain(name);
    expect(trigger.querySelector('.type-engine')?.classList).toContain('text-micro');

    await choose(/^claude-sonnet-4-5/u);
    const set = await chip('Model for this run: claude-sonnet-4-5');
    for (const name of CHIP_CLASSES.split(' ')) expect(set.classList).toContain(name);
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

  it('keeps the chip’s flags out of the Options count', async () => {
    renderComposer(modelHost());
    await chip('Model for this run: claude-haiku-4-5');

    await choose(/^claude-sonnet-4-5/u);

    await waitFor(() => {
      expect(twinText()).toContain('--model');
    });
    expect(screen.getByRole('button', { name: /^Options/u }).textContent).toBe('Options');
  });

  it('counts drawer options but not the chip’s', async () => {
    renderComposer(modelHost());
    await chip('Model for this run: claude-haiku-4-5');
    await choose(/^No AI/u);
    await userEvent.click(screen.getByRole('button', { name: /^Options/u }));

    await userEvent.click(await screen.findByRole('radio', { name: 'short' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Options/u }).textContent).toBe(
        'Options · 1 changed',
      );
    });
  });

  it('leaves the chip’s choice out of the drawer’s count and its Reset', async () => {
    renderComposer(modelHost());
    await chip('Model for this run: claude-haiku-4-5');
    await choose(/^claude-sonnet-4-5/u);
    await userEvent.click(screen.getByRole('button', { name: /^Options/u }));

    const drawer = await screen.findByRole('complementary');
    expect(within(drawer).getByText('0 changed')).toBeDefined();
    expect(within(drawer).getByRole('button', { name: 'Reset' })).toHaveProperty('disabled', true);

    await userEvent.click(await screen.findByRole('radio', { name: 'short' }));
    await waitFor(() => {
      expect(within(drawer).getByText('1 changed')).toBeDefined();
    });
    await userEvent.click(within(drawer).getByRole('button', { name: 'Reset' }));

    await waitFor(() => {
      expect(twinText()).not.toContain('short');
    });
    expect(twinText()).toContain('--provider anthropic --model claude-sonnet-4-5');
    expect(
      (await chip('Model for this run: claude-sonnet-4-5')).getAttribute('data-set-here'),
    ).toBe('true');
  });

  it('never offers the model rows in the drawer', async () => {
    renderComposer(modelHost());
    await chip('Model for this run: claude-haiku-4-5');
    await userEvent.click(screen.getByRole('button', { name: /^Options/u }));

    await waitFor(() => {
      expect(document.querySelector('[data-field="--length"]')).not.toBeNull();
    });
    for (const flag of ['--provider', '--model', '--no-llm']) {
      expect(document.querySelector(`[data-field="${flag}"]`)).toBeNull();
    }
    for (const label of ['Model provider', 'Model', 'Work without a model']) {
      expect(screen.queryByText(label, { exact: true })).toBeNull();
    }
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

/** Whether a React Aria button is disabled. */
function isOff(button: HTMLElement): boolean {
  return button.hasAttribute('disabled') || button.getAttribute('data-disabled') === 'true';
}

async function openMenu(): Promise<HTMLElement> {
  await userEvent.click(await chip());
  return screen.findByRole('menu', { name: /^Model for this run/u });
}

function radioNames(menu: HTMLElement): string[] {
  return within(menu)
    .getAllByRole('menuitemradio')
    .map(
      (item) => item.querySelector('[data-part="description"]')?.previousSibling?.textContent ?? '',
    );
}

const NOT_READY: ProviderReadiness = {
  ready: false,
  provider: 'anthropic',
  model: 'claude-haiku-4-5',
  reason: 'No credential for anthropic is set up on this computer.',
  fix: { label: 'Set up anthropic', path: ['init'], argv: [] },
};

describe('@no-llm composer: model choice in every mode and state (FEAT-074 TASK-002)', () => {
  it('Do lists models only, and a not-ready provider still blocks Start', async () => {
    renderComposer(modelHost().answer('read.provider_readiness', NOT_READY));
    await userEvent.click(screen.getByRole('radio', { name: 'Do' }));
    await userEvent.type(screen.getByRole('textbox', { name: /Goal/u }), 'fill the form');

    const menu = await openMenu();

    expect(radioNames(menu)).toEqual(['claude-haiku-4-5', 'claude-sonnet-4-5', 'llama3.1:8b']);
    expect(within(menu).queryByRole('menuitemradio', { name: /No AI/u })).toBeNull();
    await userEvent.keyboard('{Escape}');
    expect(await screen.findByRole('note')).toBeDefined();
    expect(isOff(screen.getByRole('button', { name: /^Start/u }))).toBe(true);
  });

  it.each(['Run'] as const)('%s shows no chip', async (mode) => {
    renderComposer(modelHost().answer('read.list', { items: [], next_cursor: null }));
    await chip('Model for this run: claude-haiku-4-5');

    await userEvent.click(screen.getByRole('radio', { name: mode }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Model for this run/u })).toBeNull();
    });
  });

  it('Resume shows no chip', async () => {
    renderComposer(modelHost(), {
      initialPath: 'resume',
      initialValues: { resume: { positional: 'r-1', options: {} } },
    });

    await screen.findByRole('textbox', { name: /Run ID/u });

    expect(screen.queryByRole('button', { name: /^Model for this run/u })).toBeNull();
  });

  it('labels a model the registry lacks by where it comes from', async () => {
    const rpc = modelHost([MODEL_ROWS[1]!]);
    renderComposer(rpc);

    const menu = await (async () => {
      await chip('Model for this run: claude-haiku-4-5');
      return openMenu();
    })();

    const items = within(menu).getAllByRole('menuitemradio');
    expect(items[1]?.textContent).toBe('claude-haiku-4-5anthropic · your preference');
    expect(items[1]?.getAttribute('aria-checked')).toBe('true');
  });

  it('an empty registry shows the model that applies, No AI and Add a model', async () => {
    renderComposer(modelHost([]));
    await chip('Model for this run: claude-haiku-4-5');

    const menu = await openMenu();

    expect(
      within(menu)
        .getAllByRole('menuitemradio')
        .map((item) => item.textContent),
    ).toEqual([
      'claude-haiku-4-5anthropic · your preference',
      'No AISearch and extract only, no model',
    ]);
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Add a model in Settings › Models']);
  });

  it('marks a model with no key, and it stays selectable', async () => {
    renderComposer(modelHost());
    await chip('Model for this run: claude-haiku-4-5');
    const menu = await openMenu();
    const llama = within(menu).getByRole('menuitemradio', { name: /^llama3\.1:8b/u });

    expect(llama.querySelector('.text-signal-partial-ink')?.textContent).toBe(' · no key saved');
    expect(llama.getAttribute('aria-disabled')).not.toBe('true');

    await userEvent.click(llama);

    await waitFor(() => {
      expect(twinText()).toContain('--provider ollama --model llama3.1:8b');
    });
  });

  it('a template with No AI says why under the bar and holds Start', async () => {
    renderComposer(modelHost(), {
      initialValues: { ask: { positional: 'q', options: { template: 'weekly-digest' } } },
    });
    await chip('Model for this run: claude-haiku-4-5');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(isOff(screen.getByRole('button', { name: /^Start/u }))).toBe(false);

    await userEvent.click(await chip());
    await userEvent.click(await screen.findByRole('menuitemradio', { name: /^No AI/u }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('templates require LLM mode; drop --no-llm or drop --template');
    expect(alert.getAttribute('data-part')).toBe('model-error');
    expect(alert.className).toContain('text-signal-failed-ink');
    expect(isOff(screen.getByRole('button', { name: /^Start/u }))).toBe(true);
  });

  it('Ctrl+Enter does not start while the model choice has a problem', async () => {
    const onSubmit = vi.fn(() => Promise.resolve());
    renderComposer(modelHost(), {
      onSubmit,
      initialValues: {
        ask: { positional: 'q', options: { template: 'weekly-digest', llm: true } },
      },
    });
    await screen.findByRole('alert');

    screen.getByRole('textbox', { name: /Question/u }).focus();
    await userEvent.keyboard('{Control>}{Enter}{/Control}');

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('a failed model list still names the model, says why, and leaves Start usable', async () => {
    const rpc = modelHost().answer('read.model.list', () => {
      throw new Error('config.yaml could not be read.');
    });
    renderComposer(rpc, { initialValues: { ask: { positional: 'q', options: {} } } });

    await chip('Model for this run: claude-haiku-4-5');
    const menu = await openMenu();

    const failure = within(menu).getByRole('menuitemradio', { name: /could not be read/u });
    expect(failure.textContent).toContain('config.yaml could not be read.');
    expect(failure.getAttribute('aria-disabled')).toBe('true');
    await userEvent.keyboard('{Escape}');
    expect(isOff(screen.getByRole('button', { name: /^Start/u }))).toBe(false);
  });

  it('a Run again prefill with --no-llm opens on No AI, set here', async () => {
    const values = valuesFromArgv('ask', ['q', '--no-llm'], '/');
    renderComposer(modelHost(), { initialValues: { ask: values! } });

    const trigger = await chip('Model for this run: No AI');

    expect(trigger.getAttribute('data-set-here')).toBe('true');
    await waitFor(() => {
      expect(twinText()).toContain('--no-llm');
    });
  });

  it('a Run again prefill with a model opens on it, set here', async () => {
    const values = valuesFromArgv(
      'research',
      ['q', '--provider', 'anthropic', '--model', 'claude-sonnet-4-5'],
      '/',
    );
    renderComposer(modelHost(), { initialPath: 'research', initialValues: { research: values! } });

    const trigger = await chip('Model for this run: claude-sonnet-4-5');

    expect(trigger.getAttribute('data-set-here')).toBe('true');
  });
});
