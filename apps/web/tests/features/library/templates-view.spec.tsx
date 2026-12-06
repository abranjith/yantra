/**
 * Library › Templates as Interface Study 02 `Library-templates` draws it
 * (FEAT-073 TASK-010): a list beside a preview, selection in the URL,
 * Outline and File, the lint result inline, Remove confirmed, the empty
 * state.
 */

import { act, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { CommandInvocation, TemplateListResult, TemplateShowResult } from '@yantra/protocol';
import { describe, expect, it } from 'vitest';

import { TEMPLATES_INTRO } from '../../../src/features/library/TemplatesView.js';
import { expectNoAxeViolations } from '../../support/axe.js';
import { readAnswer } from '../../support/cli-documents.js';
import { FakeRpc, renderAt } from '../../support/fake-rpc.js';

const MODIFIED = '2026-11-12T09:00:00.000Z';

function row(
  name: string,
  description: string,
  tags: string[],
): TemplateListResult['items'][number] {
  return {
    name,
    tags,
    description,
    slotCount: 3,
    modified: MODIFIED,
    path: `/home/u/.yantra/templates/${name}.md`,
  };
}

const LIST: TemplateListResult = {
  schemaVersion: '0.2',
  kind: 'template_list',
  tag: null,
  items: [
    row('comparison-table', 'One table comparing options.', ['shopping', 'compare']),
    row('weekly-briefing', 'What changed this week.', ['news']),
  ],
};

const SHOWN: Record<string, TemplateShowResult> = {
  'comparison-table': {
    schemaVersion: '0.2',
    kind: 'template_show',
    name: 'comparison-table',
    path: '/home/u/.yantra/templates/comparison-table.md',
    markdown:
      '---\nname: comparison-table\n---\n## Verdict\n{{ verdict | markdown, max_words=60 }}\n',
    template: {
      name: 'comparison-table',
      description: 'One table comparing options.',
      guidance: 'Compare like with like.',
      tags: ['shopping'],
      hash: 'h1',
      slotCount: 2,
    },
    slots: [
      {
        key: 'verdict',
        kind: 'markdown',
        heading: 'Verdict',
        constraints: { maxWords: 60 },
        columns: null,
        guidance: 'Two sentences.',
      },
      {
        key: 'sources',
        kind: 'sources',
        heading: 'Sources',
        constraints: {},
        columns: null,
        guidance: null,
      },
    ],
  },
  'weekly-briefing': {
    schemaVersion: '0.2',
    kind: 'template_show',
    name: 'weekly-briefing',
    path: '/home/u/.yantra/templates/weekly-briefing.md',
    markdown: '## What changed\n{{ changes | list, min=1 }}\n',
    template: {
      name: 'weekly-briefing',
      description: null,
      guidance: null,
      tags: [],
      hash: 'h2',
      slotCount: 1,
    },
    slots: [
      {
        key: 'changes',
        kind: 'list',
        heading: 'What changed',
        constraints: { min: 1 },
        columns: null,
        guidance: null,
      },
    ],
  },
};

function host(list: TemplateListResult = LIST): FakeRpc {
  return new FakeRpc()
    .answer('read.template.list', readAnswer('TemplateListResult', list))
    .answer('read.template.show', (params) =>
      readAnswer('TemplateShowResult', SHOWN[(params.args as string[])[0] ?? ''])(params),
    )
    .answer('command.invoke', (params) => {
      const invocation = params.invocation as CommandInvocation;
      return {
        invocation_id: invocation.invocation_id,
        state: 'queued',
        execution_class: 'mutate',
        path: invocation.path,
        run_id: null,
        queued_at: MODIFIED,
        review: null,
        result: null,
      };
    });
}

function card(name: string): HTMLElement {
  return document.querySelector<HTMLElement>(`[data-template="${name}"]`)!;
}

async function openTemplates(path = '/templates', rpc = host()) {
  const rendered = await renderAt(path, rpc);
  await screen.findByRole('list', { name: 'Slots' });
  return rendered;
}

describe('@no-llm Library › Templates', () => {
  it('lists the templates and previews the first when none is selected', async () => {
    await openTemplates();
    expect(screen.getByText(TEMPLATES_INTRO)).toBeDefined();
    expect(card('comparison-table').getAttribute('aria-pressed')).toBe('true');
    expect(card('weekly-briefing').getAttribute('aria-pressed')).toBe('false');
    expect(within(card('comparison-table')).getByText('compare')).toBeDefined();
    expect(within(card('comparison-table')).getByText(/^edited /u)).toBeDefined();
    const preview = document.querySelector<HTMLElement>('[data-part="template-preview"]')!;
    expect(within(preview).getByRole('heading', { name: 'comparison-table' })).toBeDefined();
    expect(within(preview).getByText('Whole document: Compare like with like.')).toBeDefined();
    expect(within(preview).getByText('Up to 60 words')).toBeDefined();
    expect(within(preview).getByText('Two sentences.')).toBeDefined();
    expect(within(preview).getByText('Added by Yantra from the run’s evidence')).toBeDefined();
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('selects through the URL', async () => {
    const user = userEvent.setup();
    const rendered = await openTemplates();
    await user.click(card('weekly-briefing'));
    await waitFor(() => {
      expect(rendered.router.state.location.search).toMatchObject({ selected: 'weekly-briefing' });
    });
    expect(await screen.findByRole('heading', { level: 2, name: 'weekly-briefing' })).toBeDefined();
    expect(card('weekly-briefing').getAttribute('aria-pressed')).toBe('true');
  });

  it('opens on the template the URL names, and flags its unbounded list', async () => {
    await renderAt('/templates?selected=weekly-briefing', host());
    expect(await screen.findByRole('heading', { level: 2, name: 'weekly-briefing' })).toBeDefined();
    const note = await screen.findByRole('note');
    expect(note.textContent).toContain('“What changed” has no upper limit.');
    expect(screen.getByText('No whole-document guidance.')).toBeDefined();
  });

  it('toggles between Outline and the file verbatim', async () => {
    const user = userEvent.setup();
    await openTemplates();
    await user.click(screen.getByRole('radio', { name: 'File' }));
    const file = screen.getByLabelText('Template file');
    expect(file.textContent).toBe(SHOWN['comparison-table']!.markdown);
    expect(screen.queryByRole('list', { name: 'Slots' })).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'Outline' }));
    expect(screen.getByRole('list', { name: 'Slots' })).toBeDefined();
  });

  it('checks it with template lint and shows the result inline', async () => {
    const user = userEvent.setup();
    const rpc = host();
    await openTemplates('/templates', rpc);
    await user.click(screen.getByRole('button', { name: 'Check it' }));
    await waitFor(() => {
      expect(rpc.paramsOf('command.invoke')).toHaveLength(1);
    });
    const invocation = rpc.paramsOf('command.invoke')[0]!.invocation as CommandInvocation;
    expect(invocation.path).toEqual(['template', 'lint']);
    expect(invocation.argv).toEqual(['comparison-table']);
    expect(screen.getByText('Checking…')).toBeDefined();

    act(() => {
      rpc.notify('invocation.result', {
        invocation_id: invocation.invocation_id,
        outcome: { type: 'result', exit_code: 0, envelope: null, text: 'slots: 2' },
      });
    });
    expect(await screen.findByText('No problems found.')).toBeDefined();
  });

  it('shows a lint failure in words', async () => {
    const user = userEvent.setup();
    const rpc = host();
    await openTemplates('/templates', rpc);
    await user.click(screen.getByRole('button', { name: 'Check it' }));
    await waitFor(() => {
      expect(rpc.paramsOf('command.invoke')).toHaveLength(1);
    });
    const invocation = rpc.paramsOf('command.invoke')[0]!.invocation as CommandInvocation;
    act(() => {
      rpc.notify('invocation.result', {
        invocation_id: invocation.invocation_id,
        outcome: {
          type: 'error',
          exit_code: 2,
          code: 'template_invalid',
          message: 'Slot verdict has max_words below min_words.',
          remediation: 'Fix the bounds and save it again.',
        },
      });
    });
    expect(await screen.findByText('Problems found')).toBeDefined();
    expect(
      screen.getByText(
        'Slot verdict has max_words below min_words. Fix the bounds and save it again.',
      ),
    ).toBeDefined();
  });

  it('asks before Remove deletes the template', async () => {
    const user = userEvent.setup();
    const rpc = host();
    await openTemplates('/templates', rpc);
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove comparison-table' });
    expect(within(dialog).getByDisplayValue('comparison-table')).toBeDefined();
    const submit = within(dialog)
      .getAllByRole('button')
      .find((button) => button.getAttribute('type') === 'submit')!;
    await user.click(submit);
    // The danger confirmation comes first; nothing is sent until it is accepted.
    expect(await screen.findByRole('alertdialog')).toBeDefined();
    expect(rpc.paramsOf('command.invoke')).toHaveLength(0);
  });

  it('opens Use in a run on Mission with the template set', async () => {
    await openTemplates();
    const link = screen.getByRole('link', { name: 'Use in a run' });
    expect(link.getAttribute('href')).toBe('/mission?template=comparison-table');
  });

  it('shows the CLI twin for the selected template', async () => {
    await openTemplates();
    expect(screen.getByText(/yantra template show comparison-table/u)).toBeDefined();
  });

  it('says so when no template is saved', async () => {
    await renderAt('/templates', host({ ...LIST, items: [] }));
    expect(
      await screen.findByText(
        'No saved templates yet. Start one with New template, or add a Markdown template file.',
      ),
    ).toBeDefined();
    expect(screen.getByRole('button', { name: 'New template' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Add a template file' })).toBeDefined();
  });

  it('has no axe violations', async () => {
    const rendered = await openTemplates();
    await expectNoAxeViolations(rendered.container);
  });
});
