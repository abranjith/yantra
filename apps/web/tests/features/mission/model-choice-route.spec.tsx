/**
 * The model chip's "Add a model" (FEAT-074 TASK-002), through the real
 * router: it leaves Mission for Settings › Models with the Add form open.
 */

import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { ADD_MODEL_HREF } from '../../../src/features/composer/ModelChoice.js';
import { renderAt } from '../../support/fake-rpc.js';
import { modelHost } from '../../support/model-host.js';

function host() {
  return modelHost()
    .answer('read.onboarding_status', { config_exists: true })
    .answer('read.list', { items: [], next_cursor: null })
    .answer('inbox.list', { items: [], count: 0 })
    .answer('attendance.heartbeat', {});
}

describe('@no-llm Mission model chip: Add a model', () => {
  it('links to Settings › Models with the Add form open', async () => {
    expect(ADD_MODEL_HREF).toBe('/settings/models?do=model%20add');
    const { router } = await renderAt('/mission', host());

    await userEvent.click(
      await screen.findByRole('button', { name: 'Model for this run: claude-haiku-4-5' }),
    );
    const menu = await screen.findByRole('menu', { name: /^Model for this run/u });
    await userEvent.click(
      within(menu).getByRole('menuitem', { name: 'Add a model in Settings › Models' }),
    );

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/settings/models');
    });
    expect(router.state.location.search).toMatchObject({ do: 'model add' });
    expect(await screen.findByRole('dialog', { name: /Add a model/u })).toBeDefined();
  });
});
