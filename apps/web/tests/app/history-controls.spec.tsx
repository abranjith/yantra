/**
 * Back, Forward and Reload in the top bar (FEAT-074 TASK-006), through the
 * real router.
 */

import { act, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppShell } from '../../src/app/shell/AppShell.js';
import {
  HISTORY_TOOLTIPS,
  UNAVAILABLE_CLASSES,
  canGoForward,
  currentNavigation,
} from '../../src/app/shell/HistoryControls.js';
import { browserNav } from '../../src/host/browser-nav.js';
import { ConnectionStore } from '../../src/host/connection-store.js';
import { FakeRpc, renderAt } from '../support/fake-rpc.js';

function host(): FakeRpc {
  return new FakeRpc()
    .answer('read.mission_context', { home: '/home/u', platform: 'linux' })
    .answer('read.template.list', { schema: null, value: { items: [] }, next_cursor: null })
    .answer('read.effective_options', { path: ['ask'], mode: 'llm', options: [] })
    .answer('read.list', { items: [], next_cursor: null })
    .answer('inbox.list', { items: [], count: 0 })
    .answer('attendance.heartbeat', {});
}

function history(): HTMLElement {
  return screen.getByRole('group', { name: 'History' });
}

function control(name: 'Back' | 'Forward' | 'Reload'): HTMLElement {
  return within(history()).getByRole('button', { name });
}

function isOff(button: HTMLElement): boolean {
  return button.hasAttribute('disabled') || button.getAttribute('data-disabled') === 'true';
}

/** A stand-in for the window's Navigation API. */
class FakeNavigation {
  public canGoForward: boolean;
  private readonly listeners = new Set<() => void>();

  public constructor(canGoForward: boolean) {
    this.canGoForward = canGoForward;
  }

  public addEventListener(_type: string, listener: () => void): void {
    this.listeners.add(listener);
  }

  public removeEventListener(_type: string, listener: () => void): void {
    this.listeners.delete(listener);
  }

  public get listening(): number {
    return this.listeners.size;
  }

  /** The current entry changed (a history move the router may not see). */
  public change(canGoForward: boolean): void {
    this.canGoForward = canGoForward;
    for (const listener of this.listeners) listener();
  }
}

function installNavigation(navigation: FakeNavigation | undefined): void {
  Object.defineProperty(globalThis, 'navigation', {
    value: navigation,
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  installNavigation(undefined);
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'navigation');
  vi.restoreAllMocks();
});

describe('@no-llm canGoForward', () => {
  it('is off only when the Navigation API says so', () => {
    expect(canGoForward(undefined)).toBe(true);
    expect(canGoForward({})).toBe(true);
    expect(canGoForward({ canGoForward: true })).toBe(true);
    expect(canGoForward({ canGoForward: false })).toBe(false);
  });

  it('reads the window’s Navigation API', () => {
    const navigation = new FakeNavigation(false);
    installNavigation(navigation);

    expect(currentNavigation()).toBe(navigation);
    expect(canGoForward()).toBe(false);
  });
});

describe('@no-llm history controls (FEAT-074)', () => {
  it('turns Back on after a navigation, and Back returns to Mission', async () => {
    const { router } = await renderAt('/mission', host());
    expect(isOff(control('Back'))).toBe(true);

    await userEvent.click(screen.getByRole('link', { name: 'Ledger' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/runs');
    });
    await waitFor(() => {
      expect(isOff(control('Back'))).toBe(false);
    });

    await userEvent.click(control('Back'));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/mission');
    });
    await waitFor(() => {
      expect(isOff(control('Back'))).toBe(true);
    });
  });

  it('Forward follows the Navigation API, and walks forward', async () => {
    const navigation = new FakeNavigation(false);
    installNavigation(navigation);
    const { router } = await renderAt('/mission', host());
    expect(isOff(control('Forward'))).toBe(true);

    await userEvent.click(screen.getByRole('link', { name: 'Ledger' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/runs');
    });
    await userEvent.click(control('Back'));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/mission');
    });
    act(() => {
      navigation.change(true);
    });

    await waitFor(() => {
      expect(isOff(control('Forward'))).toBe(false);
    });
    await userEvent.click(control('Forward'));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/runs');
    });
  });

  it('re-reads Forward when the current entry changes', async () => {
    const navigation = new FakeNavigation(true);
    installNavigation(navigation);
    await renderAt('/mission', host());
    expect(isOff(control('Forward'))).toBe(false);
    expect(navigation.listening).toBe(1);

    act(() => {
      navigation.change(false);
    });

    expect(isOff(control('Forward'))).toBe(true);
  });

  it('keeps Forward on where the Navigation API is absent', async () => {
    await renderAt('/mission', host());

    expect(isOff(control('Forward'))).toBe(false);
  });

  it('draws a direction with nowhere to go as a faded bare glyph, as Study 02 does', async () => {
    await renderAt('/mission', host());
    const back = control('Back');

    expect(isOff(back)).toBe(true);
    for (const name of UNAVAILABLE_CLASSES.split(' ')) expect(back.classList).toContain(name);
    // Important, so they win over the primitive's sunken disabled box.
    expect(UNAVAILABLE_CLASSES).toMatch(/disabled:bg-transparent!/u);
    expect(UNAVAILABLE_CLASSES).toMatch(/disabled:border-transparent!/u);
    expect(isOff(control('Reload'))).toBe(false);
  });

  it('Reload reloads the window once', async () => {
    const reload = vi.spyOn(browserNav, 'reload').mockImplementation(() => undefined);
    await renderAt('/mission', host());

    await userEvent.click(control('Reload'));

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('names the keys in its tooltips', async () => {
    expect(HISTORY_TOOLTIPS).toEqual({
      back: 'Back (Alt+←)',
      forward: 'Forward (Alt+→)',
      reload: 'Reload (F5)',
    });
    await renderAt('/mission', host());

    // Keyboard focus opens a tooltip at once; Back is off, so Tab starts at Forward.
    await userEvent.tab();
    expect(document.activeElement).toBe(control('Forward'));
    expect((await screen.findByRole('tooltip')).textContent).toBe('Forward (Alt+→)');

    await userEvent.tab();
    expect(document.activeElement).toBe(control('Reload'));
    await waitFor(() => {
      expect(screen.getByRole('tooltip').textContent).toBe('Reload (F5)');
    });
  });

  it('gives each icon-only control its own name', async () => {
    await renderAt('/mission', host());

    expect(
      within(history())
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Back', 'Forward', 'Reload']);
  });

  it('stops listening when the bar goes away', async () => {
    const navigation = new FakeNavigation(true);
    installNavigation(navigation);
    const { unmount } = await renderAt('/mission', host());
    expect(navigation.listening).toBe(1);

    unmount();

    expect(navigation.listening).toBe(0);
  });

  it('is absent once the session has ended', () => {
    const store = new ConnectionStore();
    store.set({ status: 'session_ended' });

    render(
      <AppShell store={store}>
        <p>page</p>
      </AppShell>,
    );

    expect(screen.queryByRole('group', { name: 'History' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Session ended' })).toBeDefined();
  });
});
