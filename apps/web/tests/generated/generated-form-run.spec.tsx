// @no-llm
/**
 * A generated command form's Run, in the real app (fix app-ui-defects): it
 * used to send the command and then say nothing and stay open. Now it follows
 * the command: success closes the dialog, says so and re-reads the page; a
 * failure stays in the dialog in the command's own words.
 */

import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { CommandInvocation } from '@yantra/protocol';
import { describe, expect, it } from 'vitest';

import { cliDocument, readAnswer } from '../support/cli-documents.js';
import { FakeRpc, renderAt } from '../support/fake-rpc.js';
import { useFixedLayout } from '../support/layout.js';

useFixedLayout(1200, 600);

function installationHost(): FakeRpc {
  return new FakeRpc()
    .answer('read.config.path', readAnswer('ConfigPathResult', cliDocument('config.path.action')))
    .answer('read.config.list', readAnswer('ConfigListResult', cliDocument('config.list.action')))
    .answer(
      'read.config.validate',
      readAnswer('ConfigValidateResult', cliDocument('config.validate.action')),
    );
}

/** A host that accepts `command.invoke` and remembers the invocation it was sent. */
function invokingHost(): { rpc: FakeRpc; sent: () => CommandInvocation } {
  let invocation: CommandInvocation | undefined;
  const rpc = installationHost().answer('command.invoke', (params) => {
    invocation = params.invocation as CommandInvocation;
    return {
      invocation_id: invocation.invocation_id,
      state: 'running',
      execution_class: 'mutate',
      path: invocation.path,
      run_id: null,
      queued_at: '2026-12-08T10:00:00.000Z',
      review: null,
      result: null,
    };
  });
  return {
    rpc,
    sent: () => {
      if (invocation === undefined) throw new Error('nothing was invoked');
      return invocation;
    },
  };
}

async function openAndRun(): Promise<HTMLElement> {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Set a value' }));
  const dialog = await screen.findByRole('dialog', { name: 'Set a value' });
  const [key, value] = within(dialog).getAllByRole('textbox');
  await user.type(key!, 'search.provider');
  await user.type(value!, 'tavily');
  await user.click(within(dialog).getByRole('button', { name: 'Run' }));
  return dialog;
}

describe('@no-llm Generated form Run', () => {
  it('closes the dialog, says it is done and re-reads the page on success', async () => {
    const { rpc, sent } = invokingHost();
    await renderAt('/settings/installation', rpc);
    await screen.findByRole('grid', { name: 'Storage locations' });
    const dialog = await openAndRun();
    await waitFor(() => {
      expect(rpc.paramsOf('command.invoke')).toHaveLength(1);
    });
    // While it runs, the dialog says so and Run cannot be pressed again.
    expect(within(dialog).getByRole('button', { name: /Running/u })).toBeDefined();
    const readsBefore = rpc.paramsOf('read.config.list').length;

    rpc.notify('invocation.result', {
      invocation_id: sent().invocation_id,
      outcome: { type: 'result', exit_code: 0, envelope: null, text: null },
    });

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Set a value' })).toBeNull();
    });
    expect(await screen.findByText('yantra config set finished.')).toBeDefined();
    await waitFor(() => {
      expect(rpc.paramsOf('read.config.list').length).toBeGreaterThan(readsBefore);
    });
  });

  it('keeps the dialog open with the command’s words when it fails', async () => {
    const { rpc, sent } = invokingHost();
    await renderAt('/settings/installation', rpc);
    const dialog = await openAndRun();
    await waitFor(() => {
      expect(rpc.paramsOf('command.invoke')).toHaveLength(1);
    });

    rpc.notify('invocation.result', {
      invocation_id: sent().invocation_id,
      outcome: {
        type: 'error',
        exit_code: 1,
        code: 'CONFIG_KEY',
        message: 'search.provider does not accept tavily.',
        remediation: 'Use auto, brave or duckduckgo.',
      },
    });

    expect(
      await within(dialog).findByText(
        'search.provider does not accept tavily. Use auto, brave or duckduckgo.',
      ),
    ).toBeDefined();
    expect(screen.getByRole('dialog', { name: 'Set a value' })).toBeDefined();
    expect(within(dialog).getByRole('button', { name: 'Run' })).toHaveProperty('disabled', false);
  });

  it('says a command waits in the Inbox, and keeps the dialog open', async () => {
    const { rpc, sent } = invokingHost();
    await renderAt('/settings/installation', rpc);
    const dialog = await openAndRun();
    await waitFor(() => {
      expect(rpc.paramsOf('command.invoke')).toHaveLength(1);
    });

    rpc.notify('invocation.changed', {
      invocation_id: sent().invocation_id,
      state: 'needs_review',
      execution_class: 'mutate',
      path: ['config', 'set'],
      run_id: null,
      queued_at: '2026-12-08T10:00:00.000Z',
      review: null,
      result: null,
    });

    expect(await within(dialog).findByText('It is waiting for you in the Inbox.')).toBeDefined();
    expect(screen.getByRole('dialog', { name: 'Set a value' })).toBeDefined();
  });
});
