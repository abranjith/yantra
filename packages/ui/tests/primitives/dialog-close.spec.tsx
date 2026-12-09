// @no-llm
/**
 * `useCloseDialog` (fix app-ui-defects): content inside a Drshya Dialog can
 * close it when its own work is done, as a generated form does after a
 * successful run; outside a dialog there is nothing to close.
 */

import { render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import { Button } from '../../src/primitives/Button.js';
import { Dialog, DialogTrigger, useCloseDialog } from '../../src/primitives/Dialog.js';

function Finish(): ReactNode {
  const close = useCloseDialog();
  return (
    <Button
      onPress={() => {
        close?.();
      }}
    >
      {close === null ? 'Nothing to close' : 'Finish'}
    </Button>
  );
}

describe('@no-llm useCloseDialog', () => {
  it('closes a dialog opened by its trigger', async () => {
    render(
      <DialogTrigger>
        <Button>Open</Button>
        <Dialog title="Add a model">
          <Finish />
        </Dialog>
      </DialogTrigger>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('dialog', { name: 'Add a model' })).toBeDefined();

    await userEvent.click(screen.getByRole('button', { name: 'Finish' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('closes a controlled dialog through its onOpenChange', async () => {
    function Controlled(): ReactNode {
      const [open, setOpen] = useState(true);
      return (
        <>
          <span data-testid="state">{open ? 'open' : 'closed'}</span>
          <Dialog title="Edit schedule" isOpen={open} onOpenChange={setOpen}>
            <Finish />
          </Dialog>
        </>
      );
    }
    render(<Controlled />);

    await userEvent.click(screen.getByRole('button', { name: 'Finish' }));

    await waitFor(() => {
      expect(screen.getByTestId('state').textContent).toBe('closed');
    });
  });

  it('is null outside a dialog', () => {
    render(<Finish />);
    expect(screen.getByRole('button', { name: 'Nothing to close' })).toBeDefined();
  });
});
