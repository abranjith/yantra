/**
 * The shell's one active-state rule, the Inbox badge and the Bindu word
 * (FEAT-073 TASK-002, Interface Study 02).
 */

import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { MAIN_SECTIONS, SETTINGS_SECTION } from '../../src/app/navigation.js';
import { MENU_LINK, TAB } from '../../src/app/shell/SectionFrame.js';
import { NAV_LINK, STATUS_WORDS, sectionCurrent } from '../../src/app/shell/TopBar.js';
import { cliDocument, readAnswer } from '../support/cli-documents.js';
import { FakeRpc, renderAt } from '../support/fake-rpc.js';
import { useFixedLayout } from '../support/layout.js';

useFixedLayout(1440, 900);

/** Mission at `path` with `open` Inbox items. */
async function renderMission(open: number, path = '/mission') {
  const rpc = new FakeRpc()
    .answer('read.mission_context', { home: '/home/u', platform: 'linux' })
    .answer('read.template.list', { schema: null, value: { items: [] }, next_cursor: null })
    .answer('read.effective_options', { path: ['ask'], mode: 'llm', options: [] })
    .answer('read.list', { items: [], next_cursor: null })
    .answer('inbox.list', () => ({ items: [], count: open }))
    .answer('attendance.heartbeat', {});
  await renderAt(path, rpc);
  return rpc;
}

/** Every element in the top bar that says where you are. */
function topBar(): HTMLElement {
  return screen.getByRole('navigation', { name: 'Main' }).closest('header')!;
}

function currentInBar(): Element[] {
  return [...topBar().querySelectorAll('[aria-current]')];
}

describe('@no-llm the top bar active state', () => {
  it('marks exactly one top-bar link, and it is the page', async () => {
    await renderMission(0);

    const current = currentInBar();
    expect(current).toHaveLength(1);
    expect(current[0]?.textContent).toBe('Mission');
    expect(current[0]?.getAttribute('aria-current')).toBe('page');
  });

  it('marks the section link `true` on a page inside the section, once per level', async () => {
    const rpc = new FakeRpc().answer(
      'read.template.list',
      readAnswer('TemplateListResult', cliDocument('template.list.action')),
    );
    await renderAt('/templates', rpc);

    const bar = currentInBar();
    expect(bar.map((link) => [link.textContent, link.getAttribute('aria-current')])).toEqual([
      ['Library', 'true'],
    ]);
    const tabs = screen.getByRole('navigation', { name: 'Library' });
    const tabCurrent = tabs.querySelectorAll('[aria-current]');
    expect(tabCurrent).toHaveLength(1);
    expect(tabCurrent[0]?.getAttribute('aria-current')).toBe('page');
  });

  it('gives the four destinations and Settings the same class set', async () => {
    await renderMission(0);

    const bar = topBar();
    const links = [
      ...within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link'),
      within(bar).getByRole('link', { name: 'Settings' }),
    ];
    const classSets = links.map((link) =>
      link.className
        .split(/\s+/u)
        .filter((name) => name.length > 0)
        .sort()
        .join(' '),
    );
    expect(new Set(classSets).size).toBe(1);
    expect(classSets[0]).toContain('aria-[current]:current-underline');
    expect(classSets[0]).not.toMatch(/bg-sunken|rounded-control/u);
  });

  it('draws active as ink, semibold and an Ion underline, inactive as ink-2', () => {
    expect(NAV_LINK).toContain('text-ink-2');
    expect(NAV_LINK).toContain('aria-[current]:text-ink');
    expect(NAV_LINK).toContain('aria-[current]:font-semibold');
    expect(NAV_LINK).toContain('aria-[current]:current-underline');
    expect(TAB).toContain('aria-[current=page]:current-underline');
    expect(MENU_LINK).toContain('aria-[current=page]:current-bar');
    expect(MENU_LINK).toContain('aria-[current=page]:bg-surface');
    expect(MENU_LINK).toContain('aria-[current=page]:font-semibold');
    // No raw palette or cleared Tailwind namespaces.
    for (const classes of [NAV_LINK, TAB, MENU_LINK]) {
      expect(classes).not.toMatch(
        /\btext-(sm|xs|base|lg)\b|rounded-(sm|md|lg|xl|2xl)\b|#[0-9a-f]/u,
      );
    }
  });

  it('computes the current mark for a section', () => {
    const ledger = MAIN_SECTIONS.find((section) => section.id === 'ledger')!;
    const mission = MAIN_SECTIONS.find((section) => section.id === 'mission')!;

    expect(sectionCurrent('/runs', ledger)).toEqual({ 'aria-current': 'page' });
    expect(sectionCurrent('/runs/r1', ledger)).toEqual({ 'aria-current': 'true' });
    expect(sectionCurrent('/inbox', ledger)).toEqual({});
    expect(sectionCurrent('/', mission)).toEqual({ 'aria-current': 'page' });
    expect(sectionCurrent('/mission/runs/r1', mission)).toEqual({ 'aria-current': 'true' });
    expect(sectionCurrent('/settings/installation', SETTINGS_SECTION)).toEqual({
      'aria-current': 'page',
    });
    expect(sectionCurrent('/health', SETTINGS_SECTION)).toEqual({ 'aria-current': 'true' });
  });
});

describe('@no-llm the Inbox badge', () => {
  it('names the link with the count and draws a Rani pill', async () => {
    await renderMission(5);

    const nav = screen.getByRole('navigation', { name: 'Main' });
    const inbox = await within(nav).findByRole('link', { name: 'Inbox 5 items need you' });
    const badge = inbox.querySelector('[data-inbox-badge]')!;
    expect(badge.textContent).toBe('5');
    expect(badge.className).toContain('bg-signal-needs-you');
    expect(badge.className).toContain('rounded-full');
  });

  it('says one item in the singular', async () => {
    await renderMission(1);

    expect(await screen.findByRole('link', { name: 'Inbox 1 item needs you' })).toBeTruthy();
  });

  it('is hidden at zero', async () => {
    await renderMission(0);

    expect(screen.getByRole('link', { name: 'Inbox' })).toBeTruthy();
    expect(document.querySelector('[data-inbox-badge]')).toBeNull();
  });
});

describe('@no-llm the status word', () => {
  it('shows the Bindu word in Rani while items need you', async () => {
    await renderMission(2);

    await screen.findByRole('img', { name: 'Yantra status: 2 items need you' });
    const word = screen.getByText(STATUS_WORDS.attention);
    expect(word.parentElement?.className).toContain('text-signal-needs-you-ink');
  });

  it('shows Idle in ink-2 with nothing open', async () => {
    await renderMission(0);

    const word = screen.getByText(STATUS_WORDS.idle);
    expect(word.parentElement?.className).toContain('text-ink-2');
  });
});

describe('@no-llm the top bar history controls (FEAT-074)', () => {
  it('puts the History group first, before the wordmark', async () => {
    await renderMission(0);

    const bar = topBar();
    const history = within(bar).getByRole('group', { name: 'History' });
    const wordmark = within(bar).getByRole('link', { name: 'Yantra, go to Mission' });
    expect(bar.firstElementChild).toBe(history);
    expect(
      history.compareDocumentPosition(wordmark) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(history).getAllByRole('button')).toHaveLength(3);
  });
});
