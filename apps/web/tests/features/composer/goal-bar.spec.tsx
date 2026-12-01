/**
 * The goal-first Mission composer (FEAT-073 TASK-003, Interface Study 02 `Main`).
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Composer, type ComposerSubmission } from '../../../src/features/composer/Composer.js';
import {
  MODE_HINTS,
  MODE_PLACEHOLDERS,
  isSubmitShortcut,
  submitKeyLabel,
} from '../../../src/features/composer/GoalBar.js';
import { RpcProvider } from '../../../src/host/app-rpc.js';
import { expectNoAxeViolations } from '../../support/axe.js';
import { workflowListAnswer } from '../../support/cli-documents.js';
import { FakeRpc } from '../../support/fake-rpc.js';

const HOME = process.platform === 'win32' ? 'C:\\Users\\u' : '/home/u';

function host(): FakeRpc {
  return new FakeRpc()
    .answer('read.mission_context', { home: HOME, platform: process.platform })
    .answer('read.template.list', { schema: null, value: { items: [] }, next_cursor: null })
    .answer('read.effective_options', (params) => ({
      path: params.path,
      mode: 'llm',
      options: [],
    }))
    .answer('read.provider_readiness', { ready: true, provider: 'anthropic', problems: [] })
    .answer(
      'read.list',
      workflowListAnswer({
        schemaVersion: '0.2',
        kind: 'list',
        items: [
          {
            kind: 'workflow',
            name: 'price-watch-orbit',
            stepCount: 5,
            securityClass: 'public',
            modifiedAt: '2026-11-01',
          },
        ],
      }),
    )
    .answer('read.workflow_params', (params) => ({ name: params.name, params: [] }));
}

function renderComposer(
  onSubmit: (submission: ComposerSubmission) => Promise<void> = () => Promise.resolve(),
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <RpcProvider rpc={host()}>
      <QueryClientProvider client={client}>
        <Composer onSubmit={onSubmit} />
      </QueryClientProvider>
    </RpcProvider>,
  );
}

function twin(): HTMLElement {
  return screen.getByRole('group', { name: 'The same command in a terminal' });
}

function twinText(): string {
  return twin().querySelector('[data-part="command"]')?.textContent ?? '';
}

function hint(): string {
  return document.querySelector('[data-part="mode-hint"]')?.textContent ?? '';
}

function goal(): HTMLTextAreaElement {
  return document.querySelector('[data-part="goal-bar"] textarea')!;
}

async function ready(): Promise<void> {
  await waitFor(() => {
    expect(twinText()).toMatch(/^yantra ask/u);
  });
}

describe('@no-llm the goal bar', () => {
  it('names the goal field for assistive technology and shows the mode example', async () => {
    renderComposer();
    await ready();

    const field = screen.getByRole('textbox', { name: /Question/u });
    expect(field.getAttribute('placeholder')).toBe(MODE_PLACEHOLDERS.ask);
    expect(field.getAttribute('rows')).toBe('3');
  });

  it('updates the placeholder, the hint and the twin when the mode changes', async () => {
    renderComposer();
    await ready();
    expect(hint()).toBe(`Ask · ${MODE_HINTS.ask}`);

    await userEvent.click(screen.getByRole('radio', { name: 'Research' }));

    await waitFor(() => {
      expect(twinText()).toMatch(/^yantra research/u);
    });
    expect(goal().getAttribute('placeholder')).toBe(MODE_PLACEHOLDERS.research);
    expect(hint()).toBe(`Research · ${MODE_HINTS.research}`);
  });

  it('shows a placeholder operand and turns Copy off while the goal is empty', async () => {
    renderComposer();
    await ready();

    expect(twinText()).toBe('yantra ask "…"');
    expect(twin().querySelector('[data-part="placeholder-operand"]')?.className ?? '').toContain(
      'text-ink-3',
    );
    expect(within(twin()).getByRole('button', { name: 'Copy' }).hasAttribute('disabled')).toBe(
      true,
    );

    await userEvent.type(goal(), 'battery warranty');

    await waitFor(() => {
      expect(twinText()).toContain('battery warranty');
    });
    expect(twin().querySelector('[data-part="placeholder-operand"]')).toBeNull();
    expect(within(twin()).getByRole('button', { name: 'Copy' }).hasAttribute('disabled')).toBe(
      false,
    );
  });

  it('submits once on Ctrl+Enter, ignoring a second press while in flight', async () => {
    let finish: () => void = () => undefined;
    const onSubmit = vi.fn(
      () =>
        new Promise<void>((done) => {
          finish = done;
        }),
    );
    renderComposer(onSubmit);
    await ready();
    await userEvent.type(goal(), 'battery warranty');

    fireEvent.keyDown(goal(), { key: 'Enter', ctrlKey: true });
    fireEvent.keyDown(goal(), { key: 'Enter', ctrlKey: true });

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('submits on ⌘+Enter too, and not on a plain Enter (a new line)', async () => {
    const onSubmit = vi.fn(() => Promise.resolve());
    renderComposer(onSubmit);
    await ready();
    await userEvent.type(goal(), 'battery warranty');

    fireEvent.keyDown(goal(), { key: 'Enter' });
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.keyDown(goal(), { key: 'Enter', metaKey: true });
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });
  });

  it('does not submit on Ctrl+Enter with nothing to do', async () => {
    const onSubmit = vi.fn(() => Promise.resolve());
    renderComposer(onSubmit);
    await ready();

    fireEvent.keyDown(goal(), { key: 'Enter', ctrlKey: true });

    expect(await screen.findByText('Enter a query.')).toBeDefined();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows the workflow picker in Run mode and the twin `yantra run <name>`', async () => {
    renderComposer();
    await ready();

    await userEvent.click(screen.getByRole('radio', { name: 'Run' }));
    expect(screen.queryByRole('textbox', { name: /Question|Goal|Topic/u })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Show suggestions|Workflow/u }));
    await userEvent.click(await screen.findByRole('option', { name: 'price-watch-orbit' }));

    await waitFor(() => {
      expect(twinText()).toBe('yantra run price-watch-orbit');
    });
  });

  it('moves between modes with the arrow keys and announces the choice', async () => {
    renderComposer();
    await ready();

    const group = screen.getByRole('radiogroup', { name: 'How Yantra should work' });
    within(group).getByRole('radio', { name: 'Ask' }).focus();
    await userEvent.keyboard('{ArrowRight}');

    const research = within(group).getByRole<HTMLInputElement>('radio', { name: 'Research' });
    expect(research.checked).toBe(true);
    expect(document.activeElement).toBe(research);
    await waitFor(() => {
      expect(twinText()).toMatch(/^yantra research/u);
    });
  });

  it('counts options set for this run on the Options button', async () => {
    renderComposer();
    await ready();
    expect(screen.getByRole('button', { name: 'Options' }).getAttribute('aria-expanded')).toBe(
      'false',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Options' }));
    expect(screen.getByRole('button', { name: 'Options' }).getAttribute('aria-expanded')).toBe(
      'true',
    );
    const length = await screen.findByRole('button', { name: /Length/u });
    await userEvent.click(length);
    await userEvent.click(await screen.findByRole('option', { name: 'short' }));

    expect(await screen.findByRole('button', { name: 'Options · 1 changed' })).toBeDefined();
  });

  it('keeps what was typed in each mode', async () => {
    renderComposer();
    await ready();
    await userEvent.type(goal(), 'ask text');

    await userEvent.click(screen.getByRole('radio', { name: 'Do' }));
    expect(goal().value).toBe('');
    await userEvent.click(screen.getByRole('radio', { name: 'Ask' }));

    expect(goal().value).toBe('ask text');
  });

  it('has no axe violations', async () => {
    const { container } = renderComposer();
    await ready();

    await expectNoAxeViolations(container);
  });
});

describe('@no-llm submit shortcut', () => {
  it('recognizes Ctrl+Enter and ⌘+Enter only', () => {
    expect(isSubmitShortcut({ key: 'Enter', ctrlKey: true, metaKey: false })).toBe(true);
    expect(isSubmitShortcut({ key: 'Enter', ctrlKey: false, metaKey: true })).toBe(true);
    expect(isSubmitShortcut({ key: 'Enter', ctrlKey: false, metaKey: false })).toBe(false);
    expect(isSubmitShortcut({ key: 'a', ctrlKey: true, metaKey: false })).toBe(false);
  });

  it('spells the key cap for the computer', () => {
    expect(submitKeyLabel('darwin')).toBe('⌘ ↵');
    expect(submitKeyLabel('win32')).toBe('Ctrl ↵');
    expect(submitKeyLabel('linux')).toBe('Ctrl ↵');
  });

  it('has a hint for every mode', () => {
    for (const hint of Object.values(MODE_HINTS)) expect(hint.length).toBeGreaterThan(10);
  });
});
