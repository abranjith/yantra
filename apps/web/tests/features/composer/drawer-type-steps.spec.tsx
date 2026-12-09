/**
 * The Options drawer's type hierarchy (FEAT-074 TASK-004): group title, then
 * option label, then help, each on a Drshya step. Drshya clears Tailwind's
 * `text-*` sizes, so a default size compiles to nothing, silently (memory:
 * Coding Standards); these tests compile the real theme to prove each step
 * used here produces CSS, and guard every class the drawer renders.
 */

import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { compile } from 'tailwindcss';
import { describe, expect, it } from 'vitest';

import { chip, modelHost, renderComposer } from '../../support/model-host.js';

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, '../../..');
const stylesDir = resolve(webRoot, '../../packages/ui/src/styles');
const require = createRequire(join(webRoot, 'package.json'));

/** The Tailwind CSS that `candidates` compile to under the Drshya theme. */
async function compiled(candidates: readonly string[]): Promise<string> {
  const input = `@import 'tailwindcss';\n@import './theme.generated.css';\n`;
  const compiler = await compile(input, {
    base: stylesDir,
    loadStylesheet: async (id: string, base: string) => {
      const path = id.startsWith('.')
        ? resolve(base, id)
        : require.resolve(id === 'tailwindcss' ? 'tailwindcss/index.css' : id);
      return { path, base: dirname(path), content: await readFile(path, 'utf8') };
    },
  });
  return compiler.build([...candidates]);
}

/** Tailwind's cleared default sizes (`text-sm`, `text-2xl`, …). */
const CLEARED_SIZE = /(^|\s)text-(xs|sm|base|lg|xl|[2-9]xl)(\/\S+)?(\s|$)/u;

async function openDrawer(): Promise<HTMLElement> {
  renderComposer(modelHost(), { initialPath: 'research' });
  await chip('Model for this run: claude-haiku-4-5');
  await userEvent.click(screen.getByRole('button', { name: /^Options/u }));
  await waitFor(() => {
    expect(document.querySelector('[data-field="--depth"]')).not.toBeNull();
  });
  return screen.getByRole('complementary', { name: /options$/u });
}

describe('@no-llm Options drawer type hierarchy (FEAT-074)', () => {
  it('sets group titles in the body step, semibold ink', async () => {
    const drawer = await openDrawer();

    const titles = drawer.querySelectorAll('[data-part="group-title"]');
    expect(titles.length).toBeGreaterThan(0);
    for (const title of titles) {
      expect(title.className).toMatch(/\btext-body\b/u);
      expect(title.className).toMatch(/\bfont-semibold\b/u);
      expect(title.className).toMatch(/\btext-ink\b/u);
    }
  });

  it('sets option labels in the caption step and help in the micro step', async () => {
    const drawer = await openDrawer();

    // A segmented row (Research hops) draws its own label and help.
    const hops = drawer.querySelector('[data-field="--depth"]')!;
    const label = within(hops as HTMLElement).getByText('Research hops');
    const help = within(hops as HTMLElement).getByText('More hops follow leads further.');
    expect(label.className).toBe('text-caption font-semibold text-ink');
    expect(help.className).toBe('text-micro text-ink-2');

    // A field drawn by the shared renderer (a number field) takes the same steps.
    const sources = drawer.querySelector('[data-field="--max-sources"]')!;
    const fieldLabel = within(sources as HTMLElement).getByText('Most sources to gather');
    expect(fieldLabel.className).toMatch(/\btext-caption\b/u);
    expect(fieldLabel.className).not.toMatch(/\btype-body\b/u);
    expect(fieldLabel.className).toMatch(/\bfont-semibold\b/u);
  });

  it('keeps the source tag on the micro step', async () => {
    const drawer = await openDrawer();

    for (const tag of drawer.querySelectorAll('[data-part="source"]')) {
      expect(tag.className).toMatch(/\btext-micro\b/u);
    }
  });

  it('uses no cleared Tailwind size anywhere in the drawer', async () => {
    const drawer = await openDrawer();
    // Open every folded group, so hidden rows are checked too.
    for (const trigger of within(drawer).queryAllByRole('button', { expanded: false })) {
      await userEvent.click(trigger);
    }

    const offenders = [drawer, ...drawer.querySelectorAll('*')]
      .map((element) => element.getAttribute('class') ?? '')
      .filter((classes) => CLEARED_SIZE.test(classes));
    expect(offenders).toEqual([]);
  });

  it('the guard itself catches a cleared size', () => {
    expect(CLEARED_SIZE.test('p-2 text-sm text-ink')).toBe(true);
    expect(CLEARED_SIZE.test('text-2xl')).toBe(true);
    expect(CLEARED_SIZE.test('text-caption text-ink-2 text-signal-partial-ink')).toBe(false);
  });

  it('compiles every step the drawer and chip use, and nothing for a cleared size', async () => {
    const css = await compiled([
      'text-body',
      'text-caption',
      'text-micro',
      'font-semibold',
      'text-ink',
      'text-ink-2',
      'text-ink-3',
      'text-accent-ink',
      'text-signal-partial-ink',
      'text-signal-failed-ink',
      'bg-accent/12',
      'border-accent',
      'rounded-full',
      'ps-6',
      'text-sm',
      'text-xs',
    ]);

    for (const step of ['text-body', 'text-caption', 'text-micro']) {
      expect(css).toContain(`.${step} {`);
    }
    expect(css).toContain('font-size: var(--text-caption)');
    expect(css).toContain('.text-signal-partial-ink {');
    expect(css).toContain('.rounded-full {');
    expect(css).not.toContain('.text-sm');
    expect(css).not.toContain('.text-xs');
  }, 30_000);
});
