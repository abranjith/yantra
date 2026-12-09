/**
 * The Options drawer's collapsible groups (FEAT-074 TASK-005, Interface Study
 * 02 `Mission-composing`): what opens by default, summaries while folded, the
 * "N set" badge, and the person's toggles winning for the life of the drawer.
 */

import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { EffectiveOptionView, EffectiveOptions } from '@yantra/protocol';
import { describe, expect, it } from 'vitest';

import {
  buildComposerModel,
  type ComposerValues,
} from '../../../src/features/composer/composer-model.js';
import type { OptionGroupId } from '../../../src/features/composer/option-groups.js';
import {
  OPEN_BY_DEFAULT,
  groupFields,
  groupSummary,
  initialExpansion,
  setCount,
} from '../../../src/features/composer/OptionsDrawer.js';
import { expectNoAxeViolations } from '../../support/axe.js';
import { chip, modelHost, renderComposer } from '../../support/model-host.js';

/** Effective values across every group, as the host would resolve them. */
const EFFECTIVE: readonly EffectiveOptionView[] = [
  { option: 'depth', flag: '--depth', value: '2', source: { kind: 'default' } },
  {
    option: 'length',
    flag: '--length',
    value: 'long',
    source: { kind: 'preference', key: 'defaults.length' },
  },
  {
    option: 'searchProvider',
    flag: '--search-provider',
    value: 'auto',
    source: { kind: 'default' },
  },
  { option: 'perQueryLimit', flag: '--per-query-limit', value: '5', source: { kind: 'default' } },
  { option: 'maxLlmCalls', flag: '--max-llm-calls', value: '40', source: { kind: 'default' } },
  { option: 'thinking', flag: '--thinking', value: 'off', source: { kind: 'default' } },
];

function host() {
  return modelHost().answer('read.effective_options', (params): EffectiveOptions => {
    const argv = params.argv as string[];
    return {
      path: params.path as string[],
      mode: 'llm',
      options: EFFECTIVE.map((item) => {
        const at = argv.indexOf(item.flag);
        return at === -1 ? item : { ...item, value: argv[at + 1] ?? '', source: { kind: 'flag' } };
      }),
    };
  });
}

function drawer(): HTMLElement {
  return screen.getByRole('complementary', { name: /options$/u });
}

/** The trigger of the group titled `title`. */
function trigger(title: string): HTMLElement {
  return within(drawer()).getByRole('button', { name: new RegExp(`^${title}`, 'u') });
}

function expanded(title: string): boolean {
  return trigger(title).getAttribute('aria-expanded') === 'true';
}

function summaryOf(group: OptionGroupId): string | null {
  return (
    drawer().querySelector(`[data-part="group-summary"][data-group="${group}"]`)?.textContent ??
    null
  );
}

function badgeOf(title: string): string | null {
  return trigger(title).querySelector('[data-part="group-set"]')?.textContent ?? null;
}

async function openResearch(values?: ComposerValues): Promise<void> {
  renderComposer(host(), {
    initialPath: 'research',
    ...(values === undefined ? {} : { initialValues: { research: values } }),
  });
  await chip('Model for this run: claude-haiku-4-5');
  await userEvent.click(screen.getByRole('button', { name: /^Options/u }));
  await waitFor(() => {
    expect(summaryOf('sources')).not.toBeNull();
  });
}

describe('@no-llm Options drawer groups: pure helpers', () => {
  const model = (options: ComposerValues['options']) =>
    buildComposerModel({
      path: 'research',
      values: { positional: 'q', options },
      effective: { path: ['research'], mode: 'llm', options: [...EFFECTIVE] },
    });

  it('opens Scope and Result by default, the rest folded', () => {
    expect([...OPEN_BY_DEFAULT]).toEqual(['scope', 'result']);
    expect(initialExpansion(groupFields('research', model({})))).toEqual({
      scope: true,
      result: true,
      sources: false,
      limits: false,
      model: false,
    });
  });

  it('opens a group holding a value set here', () => {
    expect(
      initialExpansion(groupFields('research', model({ maxLlmCalls: '5', thinking: 'high' }))),
    ).toMatchObject({ limits: true, model: true, sources: false });
  });

  it('summarizes the first three effective values of a group', () => {
    const groups = groupFields('research', model({}));

    expect(groupSummary(groups.get('sources') ?? [])).toBe(
      'Search with: auto · Results to consider per search: 5',
    );
    expect(groupSummary([])).toBe('');
  });

  it('counts the values set here', () => {
    const groups = groupFields('research', model({ depth: '3', maxSources: '20' }));

    expect(setCount(groups.get('scope') ?? [])).toBe(2);
    expect(setCount(groups.get('result') ?? [])).toBe(0);
  });
});

describe('@no-llm Options drawer groups (FEAT-074)', () => {
  it('shows every group as a level-3 heading, in order', async () => {
    await openResearch();

    expect(
      within(drawer())
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.querySelector('[data-part="group-title"]')?.textContent),
    ).toEqual(['Scope', 'Result', 'Sources', 'Limits', 'Model and browser']);
  });

  it('opens Scope and Result, and folds Sources, Limits, and Model and browser', async () => {
    await openResearch();

    expect(expanded('Scope')).toBe(true);
    expect(expanded('Result')).toBe(true);
    expect(expanded('Sources')).toBe(false);
    expect(expanded('Limits')).toBe(false);
    expect(expanded('Model and browser')).toBe(false);
    expect(within(drawer()).getByText('Research hops')).toBeDefined();
    expect(
      drawer().querySelector('[data-field="--max-llm-calls"]')?.closest('[hidden]'),
    ).not.toBeNull();
  });

  it('opens a group that holds a value set here when the drawer opens', async () => {
    await openResearch({ positional: 'q', options: { maxLlmCalls: '5' } });

    expect(expanded('Limits')).toBe(true);
    expect(expanded('Sources')).toBe(false);
    expect(badgeOf('Limits')).toBe('1 set');
  });

  it('summarizes a folded group, and drops the summary once it opens', async () => {
    await openResearch();

    expect(summaryOf('sources')).toBe('Search with: auto · Results to consider per search: 5');
    expect(summaryOf('model')).toBe('Thinking level: off');
    expect(summaryOf('scope')).toBeNull();

    await userEvent.click(trigger('Sources'));

    expect(expanded('Sources')).toBe(true);
    expect(summaryOf('sources')).toBeNull();
  });

  it('badges the values set here, and none at zero', async () => {
    await openResearch();
    expect(badgeOf('Scope')).toBeNull();

    await userEvent.click(within(drawer()).getByRole('radio', { name: '3' }));
    await userEvent.type(within(drawer()).getByRole('textbox', { name: /^Most sources/u }), '9');
    // A number field commits when it loses focus.
    await userEvent.tab();

    await waitFor(() => {
      expect(badgeOf('Scope')).toBe('2 set');
    });
    expect(badgeOf('Result')).toBeNull();
    expect(trigger('Scope').querySelector('[data-part="group-set"]')?.className).toContain(
      'bg-accent/12',
    );
  });

  it('keeps a person’s toggles through value changes and Reset', async () => {
    await openResearch();
    await userEvent.click(trigger('Scope'));
    await userEvent.click(trigger('Limits'));
    expect(expanded('Scope')).toBe(false);
    expect(expanded('Limits')).toBe(true);

    await userEvent.click(within(drawer()).getByRole('radio', { name: 'short' }));
    await waitFor(() => {
      expect(badgeOf('Result')).toBe('1 set');
    });
    expect(expanded('Scope')).toBe(false);
    expect(expanded('Limits')).toBe(true);

    await userEvent.click(within(drawer()).getByRole('button', { name: 'Reset' }));

    await waitFor(() => {
      expect(badgeOf('Result')).toBeNull();
    });
    expect(expanded('Scope')).toBe(false);
    expect(expanded('Limits')).toBe(true);
    expect(expanded('Result')).toBe(true);
  });

  it('resets expansion when the mode changes', async () => {
    await openResearch();
    await userEvent.click(trigger('Scope'));
    await userEvent.click(trigger('Sources'));

    await userEvent.click(screen.getByRole('radio', { name: 'Ask' }));

    await waitFor(() => {
      expect(screen.getByRole('complementary', { name: 'Ask options' })).toBeDefined();
    });
    expect(expanded('Scope')).toBe(true);
    expect(expanded('Sources')).toBe(false);
  });

  it('wires aria-expanded and aria-controls to the panel', async () => {
    await openResearch();

    for (const title of ['Scope', 'Sources']) {
      const button = trigger(title);
      const panel = document.getElementById(button.getAttribute('aria-controls') ?? '');
      expect(panel).not.toBeNull();
      expect(button.getAttribute('aria-expanded')).toBe(expanded(title) ? 'true' : 'false');
      expect(panel?.hasAttribute('hidden')).toBe(!expanded(title));
    }
  });

  it('is operable from the keyboard: Tab reaches a trigger, Enter and Space toggle it', async () => {
    await openResearch();
    const sources = trigger('Sources');

    // Tab walks from the drawer heading through its controls to the trigger.
    let guard = 0;
    while (document.activeElement !== sources && guard < 40) {
      await userEvent.tab();
      guard += 1;
    }
    expect(document.activeElement).toBe(sources);

    await userEvent.keyboard('{Enter}');
    expect(expanded('Sources')).toBe(true);
    await userEvent.keyboard(' ');
    expect(expanded('Sources')).toBe(false);
  });

  it('has no axe violations with open and folded groups', async () => {
    await openResearch({ positional: 'q', options: { maxLlmCalls: '5' } });

    await expectNoAxeViolations(drawer());
  });
});
