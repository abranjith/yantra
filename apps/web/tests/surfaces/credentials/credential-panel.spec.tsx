/**
 * The credential side panel and its rows (FEAT-073 TASK-013, Interface Study
 * 02 `Settings-credentials`): `?add=` opens it on a read-only name, Save
 * leaves no value behind, Not saved rows, the reference line.
 */

import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { CredentialListResult } from '@yantra/protocol';
import { describe, expect, it } from 'vitest';

import {
  KEYCHAIN_SENTENCE,
  secretReference,
  TWIN_SENTENCE,
} from '../../../src/surfaces/settings/credentials/credential-panel.js';
import { purposeWords } from '../../../src/surfaces/settings/credentials/credentials-route.js';
import { expectNoAxeViolations } from '../../support/axe.js';
import { FakeRpc, renderAt } from '../../support/fake-rpc.js';

const CANARY = 'CANARY_PANEL_SECRET_5521';

const LIST: CredentialListResult = {
  available: true,
  remedy: null,
  rows: [
    {
      key: 'model.api_key',
      source: 'keychain',
      referenced_by: [
        { kind: 'model', id: 'anthropic', ref: { kind: 'secret', key: 'model.api_key' } },
      ],
    },
    {
      key: 'tavily.api_key',
      source: 'absent',
      referenced_by: [
        { kind: 'search', id: 'tavily', ref: { kind: 'secret', key: 'tavily.api_key' } },
      ],
    },
    { key: 'bank.password', source: 'keychain', referenced_by: [] },
  ],
};

function host(): FakeRpc {
  return new FakeRpc()
    .answer('secret.list', LIST)
    .answer('secret.set', (params) => ({ status: 'set', key: params.key }))
    .answer('secret.rm', (params) => ({ status: 'removed', key: params.key }));
}

function row(name: string): HTMLElement {
  return document.querySelector<HTMLElement>(`[data-credential="${name}"]`)!;
}

function panel(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-part="credential-panel"]');
}

describe('@no-llm credential words', () => {
  it('formats the reference line', () => {
    expect(secretReference('tavily.api_key')).toBe('${secret:tavily.api_key}');
    expect(secretReference('  ')).toBe('${secret:name}');
  });

  it('says what each credential is for', () => {
    expect(purposeWords(LIST.rows[0]!)).toBe(
      'Your model provider (anthropic) · used by Ask, Research and Do',
    );
    expect(purposeWords(LIST.rows[1]!)).toBe('Tavily search');
    expect(purposeWords(LIST.rows[2]!)).toBe('Your own');
  });
});

describe('@no-llm Settings › Credentials', () => {
  it('shows referenced names with no value as Not saved, with Add', async () => {
    await renderAt('/settings/credentials', host());
    await screen.findByText('tavily.api_key');
    expect(row('tavily.api_key').dataset.state).toBe('missing');
    expect(within(row('tavily.api_key')).getByText('Not saved')).toBeDefined();
    expect(within(row('tavily.api_key')).getByRole('button', { name: 'Add' })).toBeDefined();
    expect(within(row('tavily.api_key')).queryByRole('button', { name: 'Remove' })).toBeNull();
    expect(within(row('bank.password')).getByRole('button', { name: 'Replace' })).toBeDefined();
    expect(within(row('bank.password')).getByRole('button', { name: 'Remove' })).toBeDefined();
    expect(panel()).toBeNull();
  });

  it('opens the panel from ?add= with the name read-only', async () => {
    await renderAt('/settings/credentials?add=tavily.api_key', host());
    const aside = await waitFor(() => {
      const found = panel();
      expect(found).not.toBeNull();
      return found!;
    });
    expect(within(aside).getByRole('heading', { name: 'Add tavily.api_key' })).toBeDefined();
    const name = within(aside).getByLabelText<HTMLInputElement>(/^Name/u);
    expect(name.value).toBe('tavily.api_key');
    expect(name.readOnly).toBe(true);
    expect(within(aside).getByText(KEYCHAIN_SENTENCE)).toBeDefined();
    expect(aside.querySelector('[data-part="reference"]')!.textContent).toBe(
      '${secret:tavily.api_key}',
    );
    expect(aside.querySelector('[data-part="twin"]')!.textContent).toContain(
      'yantra secret set tavily.api_key',
    );
    expect(within(aside).getByText(TWIN_SENTENCE)).toBeDefined();
  });

  it('names a new credential, and follows the name in the reference and twin', async () => {
    const user = userEvent.setup();
    await renderAt('/settings/credentials', host());
    await user.click(await screen.findByRole('button', { name: 'Add a credential' }));
    const aside = panel()!;
    expect(within(aside).getByRole('heading', { name: 'Add a credential' })).toBeDefined();
    const name = within(aside).getByLabelText<HTMLInputElement>(/^Name/u);
    expect(name.readOnly).toBe(false);
    await user.type(name, 'cyclehub.password');
    expect(aside.querySelector('[data-part="reference"]')!.textContent).toBe(
      '${secret:cyclehub.password}',
    );
  });

  it('titles Replace for a saved credential', async () => {
    const user = userEvent.setup();
    await renderAt('/settings/credentials', host());
    await screen.findByText('bank.password');
    await user.click(within(row('bank.password')).getByRole('button', { name: 'Replace' }));
    expect(within(panel()!).getByRole('heading', { name: 'Replace bank.password' })).toBeDefined();
  });

  it('clears the value on Save and keeps it out of the page', async () => {
    const user = userEvent.setup();
    const rpc = host();
    await renderAt('/settings/credentials?add=tavily.api_key', rpc);
    await waitFor(() => {
      expect(panel()).not.toBeNull();
    });
    const value = within(panel()!).getByLabelText<HTMLInputElement>(/^Value/u);
    await user.type(value, CANARY);
    await user.click(within(panel()!).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(rpc.paramsOf('secret.set')).toHaveLength(1);
    });
    expect(rpc.paramsOf('secret.set')[0]).toEqual({ key: 'tavily.api_key', value: CANARY });
    // The field was read and cleared before the request; the panel then closes.
    expect(value.value).toBe('');
    await waitFor(() => {
      expect(panel()).toBeNull();
    });
    expect(document.body.innerHTML).not.toContain(CANARY);
  });

  it('has no axe violations with the panel open', async () => {
    const rendered = await renderAt('/settings/credentials?add=tavily.api_key', host());
    await waitFor(() => {
      expect(panel()).not.toBeNull();
    });
    await expectNoAxeViolations(rendered.container);
  });
});
