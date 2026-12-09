// @no-llm
/**
 * GuardedSwitch (FEAT-068; Study 02 layout, FEAT-073 TASK-008): Deny first,
 * a held press to approve, and an untimed review for anyone not holding.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GuardedSwitch, guardedSwitchHoldMs } from '../../src/instruments/GuardedSwitch.js';
import { expectNoAxeViolations } from '../support/axe.js';

afterEach(() => {
  vi.useRealTimers();
});

function control(onDecide = vi.fn(), deadlineAt: string | null = null) {
  render(
    <main>
      <GuardedSwitch
        actionLabel="click on shop.example"
        consequence="Press and hold to confirm. Deny is the default."
        deadlineAt={deadlineAt}
        onDecide={onDecide}
      />
    </main>,
  );
  return onDecide;
}

/** A mouse pointer event: jsdom has no PointerEvent, so `pointerType` is set by hand. */
function pointer(target: Element, type: 'pointerdown' | 'pointerup'): void {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'pointerType', { value: 'mouse' });
  fireEvent(target, event);
}

describe('GuardedSwitch', () => {
  it('puts Deny first, then Hold to confirm, then the review link', () => {
    control();
    const names = screen.getAllByRole('button').map((button) => button.textContent);
    expect(names).toEqual(['Deny', 'Hold to confirm', 'Confirm without holding…']);
    expect(screen.getByRole('group', { name: 'Confirmation: click on shop.example' })).toBeTruthy();
    expect(screen.getByText('Press and hold to confirm. Deny is the default.')).toBeTruthy();
  });

  it('denies at once', async () => {
    const onDecide = control();
    await userEvent.click(screen.getByRole('button', { name: 'Deny' }));
    expect(onDecide).toHaveBeenCalledWith('denied');
  });

  it('approves only after a full hold; letting go early does nothing', () => {
    vi.useFakeTimers();
    const onDecide = control();
    const hold = screen.getByRole('button', { name: 'Hold to confirm' });

    pointer(hold, 'pointerdown');
    act(() => {
      vi.advanceTimersByTime(guardedSwitchHoldMs() - 100);
    });
    pointer(hold, 'pointerup');
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onDecide).not.toHaveBeenCalled();

    pointer(hold, 'pointerdown');
    expect(hold.hasAttribute('data-holding')).toBe(true);
    act(() => {
      vi.advanceTimersByTime(guardedSwitchHoldMs());
    });
    expect(onDecide).toHaveBeenCalledWith('granted');
  });

  it('opens an untimed review with Deny focused, from the link or Enter', async () => {
    const onDecide = control();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm without holding…' }));
    expect(screen.getByRole('group', { name: 'Review approval' })).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('Deny');

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    screen.getByRole('button', { name: 'Hold to confirm' }).focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(onDecide).toHaveBeenCalledWith('granted');
  });

  it('marks the time left volatile and disables approval once expired', () => {
    control(vi.fn(), '2000-01-01T00:00:00.000Z');
    expect(screen.getByText('Expired').hasAttribute('data-volatile')).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Hold to confirm' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect((screen.getByRole('button', { name: 'Deny' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it('has no axe violations', async () => {
    control();
    await expectNoAxeViolations(document.body);
  });
});

describe('@no-llm GuardedSwitch review link pointer (fix app-ui-defects)', () => {
  it('points like the link it looks like', () => {
    control();
    const link = screen.getByRole('button', { name: 'Confirm without holding…' });
    expect(link.classList.contains('cursor-pointer')).toBe(true);
    expect(link.classList.contains('disabled:cursor-default')).toBe(true);
  });
});
