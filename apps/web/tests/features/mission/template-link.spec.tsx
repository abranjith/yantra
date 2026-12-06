/**
 * `/mission?template=<name>` (FEAT-073 TASK-010): Library › Templates "Use in
 * a run" opens the composer with that template set, in Ask unless the link
 * names Research or Do.
 */

import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { FakeRpc, renderAt } from '../../support/fake-rpc.js';

const HOME = process.platform === 'win32' ? 'C:\\Users\\u' : '/home/u';

function host(): FakeRpc {
  return new FakeRpc()
    .answer('read.mission_context', { home: HOME, platform: process.platform })
    .answer('read.template.list', { schema: null, value: { items: [] }, next_cursor: null })
    .answer('read.effective_options', (params) => ({ path: params.path, mode: 'llm', options: [] }))
    .answer('read.onboarding_status', { config_exists: true })
    .answer('read.list', { items: [], next_cursor: null })
    .answer('inbox.list', { items: [], count: 0 })
    .answer('attendance.heartbeat', {});
}

function twinText(): string {
  return (
    screen
      .getByRole('group', { name: 'The same command in a terminal' })
      .querySelector<HTMLElement>('[data-part="command"]')?.textContent ?? ''
  );
}

describe('@no-llm Mission ?template=', () => {
  it('opens Ask with the template set', async () => {
    await renderAt('/mission?template=comparison-table', host());
    await screen.findByRole('heading', { name: 'What should Yantra find or do?' });
    await waitFor(() => {
      expect(twinText()).toContain('--template comparison-table');
    });
    expect(twinText()).toMatch(/^yantra ask /u);
  });

  it('keeps the mode a link names', async () => {
    await renderAt('/mission?template=comparison-table&mode=research&goal=Compare%20bikes', host());
    await waitFor(() => {
      expect(twinText()).toMatch(/^yantra research /u);
    });
    expect(twinText()).toContain('--template comparison-table');
  });

  it('drops a template name a link should not carry', async () => {
    await renderAt('/mission?template=..%2Fsecrets', host());
    await screen.findByRole('heading', { name: 'What should Yantra find or do?' });
    await waitFor(() => {
      expect(twinText()).toMatch(/^yantra /u);
    });
    expect(twinText()).not.toContain('--template');
  });
});
