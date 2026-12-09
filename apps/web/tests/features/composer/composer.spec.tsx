import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { EffectiveOptions } from '@yantra/protocol';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { composerArgv } from '../../../src/features/composer/composer-model.js';
import {
  Composer,
  type ComposerProps,
  type ComposerSubmission,
} from '../../../src/features/composer/Composer.js';
import { RpcProvider } from '../../../src/host/app-rpc.js';
import { expectNoAxeViolations } from '../../support/axe.js';
import { FakeRpc, renderAt } from '../../support/fake-rpc.js';

const HOME = process.platform === 'win32' ? 'C:\\Users\\u' : '/home/u';

/** A host that resolves options like the real read, for the fields under test. */
function composerHost(): FakeRpc {
  return new FakeRpc()
    .answer('read.mission_context', { home: HOME, platform: process.platform })
    .answer('read.template.list', {
      schema: null,
      value: { kind: 'template_list', items: [{ name: 'weekly-digest' }, { name: 'comparison' }] },
      next_cursor: null,
    })
    .answer('read.effective_options', (params): EffectiveOptions => {
      const argv = params.argv as string[];
      const deterministic = argv.includes('--no-llm');
      return {
        path: params.path as string[],
        mode: deterministic ? 'deterministic' : 'llm',
        options: [
          ...(deterministic
            ? []
            : [
                {
                  option: 'model',
                  flag: '--model',
                  value: 'claude-haiku-4-5',
                  source: { kind: 'env', name: 'YANTRA_AGENT_MODEL' } as const,
                },
              ]),
          {
            option: 'length',
            flag: '--length',
            value: 'long',
            source: { kind: 'preference', key: 'defaults.length' } as const,
          },
        ],
      };
    });
}

/** Whether a React Aria button is disabled. */
function isOff(button: HTMLElement): boolean {
  return button.hasAttribute('disabled') || button.getAttribute('data-disabled') === 'true';
}

function renderComposer(rpc: FakeRpc, props: ComposerProps = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = (children: ReactNode) => (
    <RpcProvider rpc={rpc}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </RpcProvider>
  );
  return render(wrap(<Composer {...props} />));
}

async function openOptions(): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: /^Options/u }));
}

/** The source tag of the drawer row for `flag`. */
function sourceOf(flag: string): string | null {
  return document.querySelector(`[data-field="${flag}"] [data-part="source"]`)?.textContent ?? null;
}

function shownFlags(): string[] {
  return [...document.querySelectorAll<HTMLElement>('[data-field]')].map(
    (node) => node.dataset.field ?? '',
  );
}

describe('@no-llm composer', () => {
  it('swaps the fields when the mode changes', async () => {
    renderComposer(composerHost());
    await openOptions();
    expect(shownFlags()).not.toContain('--no-browse');

    // The options stay open across a mode change and show the new mode's fields.
    await userEvent.click(screen.getByRole('radio', { name: 'Research' }));

    await waitFor(() => {
      expect(shownFlags()).toContain('--no-browse');
    });
    expect(screen.getByRole('textbox', { name: /Topic/u })).toBeDefined();
  });

  it('shows each effective value with where it came from', async () => {
    renderComposer(composerHost());
    await openOptions();

    await waitFor(() => {
      expect(sourceOf('--length')).toBe('Your preference');
    });
    // The model is the goal bar's: its chip names the effective one (FEAT-074).
    expect(
      await screen.findByRole('button', { name: 'Model for this run: claude-haiku-4-5' }),
    ).toBeDefined();
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'long' }).checked).toBe(true);
  });

  it('hides the model-only options when No AI is chosen', async () => {
    renderComposer(composerHost());
    await userEvent.click(
      await screen.findByRole('button', { name: 'Model for this run: claude-haiku-4-5' }),
    );

    await userEvent.click(await screen.findByRole('menuitemradio', { name: /^No AI/u }));

    await waitFor(() => {
      expect(document.querySelector('[data-part="command"]')?.textContent).toContain('--no-llm');
    });
    expect(screen.getByRole('button', { name: 'Model for this run: No AI' })).toBeDefined();
  });

  it('previews the exact command as a CLI twin', async () => {
    renderComposer(composerHost());

    await userEvent.type(screen.getByRole('textbox', { name: /Question/u }), 'what is new');

    await waitFor(() => {
      expect(document.querySelector('[data-part="command"]')?.textContent).toMatch(
        /yantra ask 'what is new'|yantra ask "what is new"/u,
      );
    });
  });

  it('asks before using a dangerous option, with Cancel focused first', async () => {
    const onSubmit = vi.fn((_: ComposerSubmission) => Promise.resolve());
    renderComposer(composerHost(), {
      initialPath: 'resume',
      initialValues: { resume: { positional: 'run-1', options: { force: true } } },
      onSubmit,
    });
    await waitFor(() => {
      expect(screen.getByRole('radio', { name: 'Resume' })).toBeDefined();
    });

    await userEvent.click(screen.getByRole('button', { name: 'Start' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Start with these options?' });
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect(within(dialog).getByText(/without the consent check/u)).toBeDefined();
    expect(onSubmit).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Start' }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(
      onSubmit.mock.calls[0]![0].model.fields.find((field) => field.flag === '--force')?.value,
    ).toBe(true);
  });

  it('keeps Start off until there is something to do, without scolding first', async () => {
    const onSubmit = vi.fn(() => Promise.resolve());
    renderComposer(composerHost(), { onSubmit });
    const start = screen.getByRole('button', { name: 'Start' });
    expect(isOff(start)).toBe(true);
    expect(screen.queryByText('Enter a query.')).toBeNull();

    await userEvent.click(start);

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.queryByText('Enter a query.')).toBeNull();
  });

  it('turns Start on once the goal has text, and off again when it is cleared', async () => {
    renderComposer(composerHost());
    const goal = screen.getByRole('textbox', { name: /Query|Question/u });

    await userEvent.type(goal, 'q');
    expect(isOff(screen.getByRole('button', { name: 'Start' }))).toBe(false);

    await userEvent.clear(goal);
    expect(isOff(screen.getByRole('button', { name: 'Start' }))).toBe(true);
  });

  it('keeps Start off for a goal of only spaces', async () => {
    renderComposer(composerHost());

    await userEvent.type(screen.getByRole('textbox', { name: /Query|Question/u }), '   ');

    expect(isOff(screen.getByRole('button', { name: 'Start' }))).toBe(true);
  });

  it('can be completed with the keyboard alone', async () => {
    const onSubmit = vi.fn((_: ComposerSubmission) => Promise.resolve());
    renderComposer(composerHost(), { onSubmit });
    await waitFor(() => {
      expect(screen.getByRole('radio', { name: 'Ask' })).toBeDefined();
    });

    let guard = 0;
    while ((document.activeElement as HTMLElement | null)?.tagName !== 'TEXTAREA' && guard < 30) {
      await userEvent.tab();
      guard += 1;
    }
    await userEvent.keyboard('what is new');
    guard = 0;
    while (
      !(document.activeElement as HTMLElement | null)?.textContent?.startsWith('Start') &&
      guard < 30
    ) {
      await userEvent.tab();
      guard += 1;
    }
    await userEvent.keyboard('{Enter}');

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });
    expect(onSubmit.mock.calls[0]![0].model.positional.value).toBe('what is new');
    expect(onSubmit.mock.calls[0]![0].cwd).toBe(HOME);
  });

  it('has no axe violations with the options open', async () => {
    const { container } = renderComposer(composerHost());
    await openOptions();
    await waitFor(() => {
      expect(sourceOf('--length')).toBe('Your preference');
    });

    await expectNoAxeViolations(container);
  });
});

describe('@no-llm composer drift baseline', () => {
  it('submits effective values resolved for exactly the options set, never a stale placeholder', async () => {
    // A slow host: each resolution answers after a delay, so a stale one is still on screen at Start.
    const rpc = composerHost().answer('read.effective_options', async (params) => {
      await new Promise((resolve) => {
        setTimeout(resolve, 50);
      });
      const argv = params.argv as string[];
      const at = argv.indexOf('--max-sources');
      return {
        path: params.path,
        mode: 'llm',
        options: [
          {
            option: 'maxSources',
            flag: '--max-sources',
            value: at === -1 ? null : argv[at + 1],
            source: at === -1 ? { kind: 'default' } : { kind: 'flag' },
          },
        ],
      };
    });
    const onSubmit = vi.fn((_: ComposerSubmission) => Promise.resolve());
    renderComposer(rpc, { onSubmit });
    await userEvent.type(screen.getByRole('textbox', { name: /Question/u }), 'q');
    await openOptions();

    await userEvent.type(screen.getByRole('textbox', { name: /^Most sources to read/u }), '12');
    await userEvent.click(screen.getByRole('button', { name: 'Start' }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });
    expect(onSubmit.mock.calls[0]![0].effective?.options).toEqual([
      { option: 'maxSources', flag: '--max-sources', value: '12', source: { kind: 'flag' } },
    ]);
  });
});

describe('@no-llm composer baseline in the resolved mode', () => {
  it('includes options that apply only in the host-resolved mode', async () => {
    // LLM_PROVIDER=none on the host: deterministic, so --pipeline-timeout applies.
    const rpc = composerHost().answer('read.effective_options', (params) => {
      const argv = params.argv as string[];
      const at = argv.indexOf('--pipeline-timeout');
      return {
        path: params.path,
        mode: 'deterministic',
        options: [
          {
            option: 'pipelineTimeout',
            flag: '--pipeline-timeout',
            value: at === -1 ? '100s' : argv[at + 1],
            source: at === -1 ? { kind: 'default' } : { kind: 'flag' },
          },
        ],
      };
    });
    const onSubmit = vi.fn((_: ComposerSubmission) => Promise.resolve());
    renderComposer(rpc, { onSubmit });
    await userEvent.type(screen.getByRole('textbox', { name: /Question/u }), 'q');
    await openOptions();
    // Limits starts folded (FEAT-074).
    await userEvent.click(screen.getByRole('button', { name: /^Limits/u }));

    await userEvent.type(
      await screen.findByRole('textbox', { name: /^Time limit without a model/u }),
      '20s',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Start' }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });
    expect(onSubmit.mock.calls[0]![0].effective?.options[0]?.value).toBe('20s');
    expect(composerArgv(onSubmit.mock.calls[0]![0].model)).toEqual([
      'q',
      '--pipeline-timeout',
      '20s',
    ]);
  });
});

describe('@no-llm Mission route', () => {
  it('is the start page: / lands on /mission and the nav names it', async () => {
    const { router } = await renderAt('/', composerHost());

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/mission');
    });
    expect(
      screen.getByRole('heading', { level: 1, name: 'What should Yantra find or do?' }),
    ).toBeDefined();
    expect(
      within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', {
        name: 'Mission',
      }),
    ).toBeDefined();
  });
});
