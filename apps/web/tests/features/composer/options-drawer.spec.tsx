/**
 * The Options drawer (FEAT-073 TASK-004, Interface Study 02 `Mission-composing`).
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { EffectiveOptions } from '@yantra/protocol';
import { formatInvocation } from '@yantra/protocol/commands';
import { describe, expect, it, vi } from 'vitest';

import { displayInvocation, hostShell } from '../../../src/features/cockpit/cli-twin.js';
import {
  buildComposerModel,
  composerArgv,
  type ComposerField,
} from '../../../src/features/composer/composer-model.js';
import { Composer, type ComposerSubmission } from '../../../src/features/composer/Composer.js';
import {
  flagText,
  highlightFlags,
  segmentChoices,
  sourceTag,
} from '../../../src/features/composer/OptionsDrawer.js';
import { RpcProvider } from '../../../src/host/app-rpc.js';
import { expectNoAxeViolations } from '../../support/axe.js';
import { FakeRpc } from '../../support/fake-rpc.js';

const HOME = process.platform === 'win32' ? 'C:\\Users\\u' : '/home/u';

function host(): FakeRpc {
  return new FakeRpc()
    .answer('read.mission_context', { home: HOME, platform: process.platform })
    .answer('read.template.list', { schema: null, value: { items: [] }, next_cursor: null })
    .answer('read.effective_options', (params): EffectiveOptions => ({
      path: params.path as string[],
      mode: 'llm',
      options: [
        { option: 'depth', flag: '--depth', value: '2', source: { kind: 'default' } },
        {
          option: 'length',
          flag: '--length',
          value: 'long',
          source: { kind: 'preference', key: 'defaults.length' },
        },
        {
          option: 'thinking',
          flag: '--thinking',
          value: 'medium',
          source: { kind: 'env', name: 'YANTRA_AGENT_THINKING' },
        },
      ],
    }));
}

function renderResearch(onSubmit = vi.fn((_: ComposerSubmission) => Promise.resolve())) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const result = render(
    <RpcProvider rpc={host()}>
      <QueryClientProvider client={client}>
        <Composer initialPath="research" onSubmit={onSubmit} />
      </QueryClientProvider>
    </RpcProvider>,
  );
  return { ...result, onSubmit };
}

function optionsButton(): HTMLElement {
  return screen.getByRole('button', { name: /^Options/u });
}

function drawer(): HTMLElement {
  return screen.getByRole('complementary', { name: 'Research options' });
}

function source(flag: string): string | null {
  return document.querySelector(`[data-field="${flag}"] [data-part="source"]`)?.textContent ?? null;
}

function twinCode(): HTMLElement {
  return screen
    .getByRole('group', { name: 'The same command in a terminal' })
    .querySelector<HTMLElement>('[data-part="command"]')!;
}

async function openDrawer(): Promise<void> {
  await userEvent.click(optionsButton());
  await waitFor(() => {
    expect(source('--length')).toBe('Your preference');
  });
}

function field(overrides: Partial<ComposerField>): ComposerField {
  return {
    optionName: 'depth',
    flag: '--depth',
    inputKind: { kind: 'enum', choices: ['1', '2', '3'], enforced_by: 'parser' },
    label: 'Depth',
    help: '',
    isSwitch: false,
    repeatable: false,
    value: undefined,
    effective: null,
    relations: [],
    danger: null,
    ...overrides,
  };
}

describe('@no-llm Options drawer', () => {
  it('is a docked complementary panel named for the mode, and the goal stays editable', async () => {
    renderResearch();
    await openDrawer();

    expect(drawer().getAttribute('id')).toBe(optionsButton().getAttribute('aria-controls'));
    expect(optionsButton().getAttribute('aria-expanded')).toBe('true');
    expect(screen.queryByRole('dialog')).toBeNull();
    const goal = screen.getByRole('textbox', { name: /Topic/u });
    await userEvent.type(goal, 'bikes');
    expect((goal as HTMLTextAreaElement).value).toBe('bikes');
  });

  it('groups the options under plain headings, the shared ones collapsed', async () => {
    renderResearch();
    await openDrawer();

    const headings = within(drawer())
      .getAllByRole('heading', { level: 3 })
      .map((heading) => heading.textContent);
    expect(headings.slice(0, 4)).toEqual(['Scope', 'Result', 'Sources', 'Limits']);
    expect(within(drawer()).getByText('Research hops')).toBeDefined();
    expect(
      within(drawer())
        .getByRole('button', { name: /Model and browser/u })
        .getAttribute('aria-expanded'),
    ).toBe('false');
    expect(
      drawer().querySelector('[data-part="group-summary"][data-group="model"]')?.textContent,
    ).toContain('Thinking level: medium');
  });

  it('tags each value with where it comes from', async () => {
    renderResearch();
    await openDrawer();

    expect(source('--depth')).toBe('Default');
    expect(source('--length')).toBe('Your preference');
    await userEvent.click(within(drawer()).getByRole('button', { name: /Model and browser/u }));
    expect(source('--thinking')).toBe('From YANTRA_AGENT_THINKING');

    await userEvent.click(within(drawer()).getByRole('radio', { name: '3' }));

    expect(source('--depth')).toBe('Set here');
    expect(
      drawer()
        .querySelector('[data-field="--depth"] [data-part="source"]')
        ?.getAttribute('data-tone'),
    ).toBe('set');
  });

  it('counts what changed and Reset clears every value set here', async () => {
    renderResearch();
    await openDrawer();
    expect(within(drawer()).getByText('0 changed')).toBeDefined();
    expect(within(drawer()).getByRole('button', { name: 'Reset' }).hasAttribute('disabled')).toBe(
      true,
    );

    await userEvent.click(within(drawer()).getByRole('radio', { name: '3' }));
    await userEvent.click(within(drawer()).getByRole('radio', { name: 'short' }));

    expect(within(drawer()).getByText('2 changed')).toBeDefined();
    expect(optionsButton().textContent).toContain('Options · 2 changed');

    await userEvent.click(within(drawer()).getByRole('button', { name: 'Reset' }));

    expect(within(drawer()).getByText('0 changed')).toBeDefined();
    expect(source('--depth')).toBe('Default');
    expect(twinCode().textContent).not.toContain('--depth');
  });

  it('sets nothing when the value that already applies is chosen', async () => {
    renderResearch();
    await openDrawer();

    await userEvent.click(within(drawer()).getByRole('radio', { name: 'long' }));

    expect(source('--length')).toBe('Your preference');
    expect(within(drawer()).getByText('0 changed')).toBeDefined();
  });

  it('moves focus to its heading on open and back to Options on Esc', async () => {
    renderResearch();
    await openDrawer();

    expect(document.activeElement).toBe(
      within(drawer()).getByRole('heading', { level: 2, name: 'Research options' }),
    );

    await userEvent.keyboard('{Escape}');

    expect(screen.queryByRole('complementary', { name: 'Research options' })).toBeNull();
    expect(document.activeElement).toBe(optionsButton());
  });

  it('closes with Close and returns focus too', async () => {
    renderResearch();
    await openDrawer();

    await userEvent.click(within(drawer()).getByRole('button', { name: 'Close options' }));

    expect(screen.queryByRole('complementary')).toBeNull();
    expect(document.activeElement).toBe(optionsButton());
  });

  it('shows each option’s flag as the command would carry it', async () => {
    renderResearch();
    await openDrawer();
    await userEvent.click(within(drawer()).getByRole('radio', { name: '3' }));

    const tip = drawer().querySelector('[data-field="--depth"] [role="tooltip"]')!;
    const invocation = displayInvocation(['research'], ['--depth', '3']);
    const bare = formatInvocation(displayInvocation(['research'], []), hostShell());
    const full = formatInvocation(invocation, hostShell());
    expect(bare.ok && full.ok).toBe(true);
    expect(tip.textContent).toBe(
      full.ok && bare.ok ? full.text.slice(bare.text.length).trim() : '',
    );
    expect(tip.textContent).toBe('--depth 3');
  });

  it('lists changed flags after the operand in the twin, highlighted, text unchanged', async () => {
    renderResearch();
    await openDrawer();
    await userEvent.type(screen.getByRole('textbox', { name: /Topic/u }), 'quiet laptops');
    await userEvent.click(within(drawer()).getByRole('radio', { name: '3' }));
    await userEvent.click(within(drawer()).getByRole('radio', { name: 'short' }));

    const formatted = formatInvocation(
      displayInvocation(['research'], ['quiet laptops', '--depth', '3', '--length', 'short']),
      hostShell(),
    );
    await waitFor(() => {
      expect(twinCode().textContent).toBe(formatted.ok ? formatted.text : '');
    });
    const highlighted = [...twinCode().querySelectorAll('[data-part="changed-flag"]')].map(
      (node) => node.textContent,
    );
    expect(highlighted).toEqual(['--depth 3', '--length short']);
    expect(twinCode().querySelector('[data-part="changed-flag"]')?.className).toContain(
      'text-accent-ink',
    );
  });

  it('links to Preferences for every-run changes', async () => {
    renderResearch();
    await openDrawer();

    expect(
      within(drawer()).getByRole('link', { name: 'Settings › Preferences' }).getAttribute('href'),
    ).toBe('/settings/preferences');
  });

  it('keeps the danger confirmation for a dangerous option', async () => {
    const onSubmit = vi.fn((_: ComposerSubmission) => Promise.resolve());
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <RpcProvider rpc={host()}>
        <QueryClientProvider client={client}>
          <Composer
            initialPath="resume"
            initialValues={{ resume: { positional: 'run-1', options: { force: true } } }}
            onSubmit={onSubmit}
          />
        </QueryClientProvider>
      </RpcProvider>,
    );
    await screen.findByRole('radio', { name: 'Resume' });

    await userEvent.click(screen.getByRole('button', { name: /^Start/u }));

    expect(
      await screen.findByRole('alertdialog', { name: 'Start with these options?' }),
    ).toBeDefined();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('has no axe violations', async () => {
    const { container } = renderResearch();
    await openDrawer();

    await expectNoAxeViolations(container);
  });
});

describe('@no-llm drawer words and flags', () => {
  it('tags every source kind', () => {
    const tag = (source: NonNullable<ComposerField['effective']>['source']) =>
      sourceTag(field({ effective: { option: 'depth', flag: '--depth', value: '2', source } }))
        .text;

    expect(tag({ kind: 'default' })).toBe('Default');
    expect(tag({ kind: 'preference', key: 'defaults.depth' })).toBe('Your preference');
    expect(tag({ kind: 'env', name: 'YANTRA_DEPTH' })).toBe('From YANTRA_DEPTH');
    expect(tag({ kind: 'flag' })).toBe('Set here');
    expect(tag({ kind: 'config', key: 'search.provider' })).toBe('From your settings');
    expect(tag({ kind: 'schedule' })).toBe('From the schedule');
    expect(tag({ kind: 'workflow' })).toBe('From the workflow');
    expect(sourceTag(field({})).text).toBe('Default');
    expect(sourceTag(field({ value: '3' }))).toEqual({ text: 'Set here', tone: 'set' });
  });

  it('segments enums of four values or fewer only', () => {
    expect(segmentChoices(field({}))).toEqual(['1', '2', '3']);
    expect(
      segmentChoices(
        field({
          inputKind: {
            kind: 'enum',
            choices: ['auto', 'google', 'duckduckgo', 'brave', 'tavily'],
            enforced_by: 'parser',
          },
        }),
      ),
    ).toBeNull();
    expect(segmentChoices(field({ isSwitch: true }))).toBeNull();
    expect(
      segmentChoices(field({ inputKind: { kind: 'number', integer: true, min: 1 } })),
    ).toBeNull();
  });

  it('formats a flag with quoting from the CLI formatter', () => {
    const model = buildComposerModel({
      path: 'do',
      values: { positional: 'x', options: {} },
      effective: null,
    });
    const saveAs = model.fields.find((item) => item.flag === '--save-as')!;

    const text = flagText(model, saveAs, 'my flow', 'posix');

    expect(text).toBe("--save-as 'my flow'");
    expect(composerArgv(model)).toEqual(['x']);
  });

  it('highlights only whole flag tokens and leaves the text intact', () => {
    const text = 'yantra research topic --max-sources 3 --depth 3';
    const { container } = render(<code>{highlightFlags(text, ['--depth 3'])}</code>);

    expect(container.textContent).toBe(text);
    expect(
      [...container.querySelectorAll('[data-part="changed-flag"]')].map((n) => n.textContent),
    ).toEqual(['--depth 3']);
    expect(render(<code>{highlightFlags(text, [])}</code>).container.textContent).toBe(text);
  });
});
