import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { SecretSetResponse } from '@yantra/protocol';
import { Button, Icon, SecretField, TextField, type SecretFieldHandle } from '@yantra/ui';
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';

import { useToasts } from '../../../app/shell/toasts.js';
import { useRpc } from '../../../host/app-rpc.js';

/** Mirrors `CREDENTIAL_KEY_PATTERN` and `CREDENTIAL_MAX_BYTES` in `@yantra/protocol`. */
const CREDENTIAL_KEY_PATTERN = /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/u;
const CREDENTIAL_MAX_BYTES = 8192;

/** What the panel says about where the value goes. */
export const KEYCHAIN_SENTENCE =
  'Goes straight to your keychain. It is never written to a file, a log or a command line.';

/** What the panel says about the terminal twin. */
export const TWIN_SENTENCE =
  'The terminal asks for the value; it is never typed as part of the command.';

/** How goals and workflows refer to a credential: `${secret:<name>}`. */
export function secretReference(name: string): string {
  const trimmed = name.trim();
  return `\${secret:${trimmed === '' ? 'name' : trimmed}}`;
}

export interface CredentialPanelProps {
  /** The credential the panel is for; undefined for "Add a credential". */
  readonly name?: string | undefined;
  /** Whether a value is saved for `name` already (the title says Replace). */
  readonly replacing: boolean;
  readonly onClose: () => void;
}

/**
 * The credential side panel (FEAT-073 TASK-013, Interface Study 02
 * `Settings-credentials`), with FEAT-071's write-only guarantees:
 *
 * - The value stays in an uncontrolled ref inside `SecretField` and is read
 *   and cleared at once on Save; it never enters React state.
 * - The mutation uses `gcTime: 0`, keeps the value out of its key, and is
 *   reset as soon as it settles, so no variable stays in the cache.
 * - `secret.set` stores it in the keychain in-process; it never reaches a
 *   command line.
 */
export function CredentialPanel({ name, replacing, onClose }: CredentialPanelProps): ReactNode {
  const rpc = useRpc();
  const queryClient = useQueryClient();
  const toasts = useToasts();
  const headingId = useId();
  const secretRef = useRef<SecretFieldHandle | null>(null);
  const fixedName = name !== undefined;
  const [nameInput, setNameInput] = useState(name ?? '');
  const [nameError, setNameError] = useState<string | null>(null);
  const [valueError, setValueError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationKey: ['credentials', 'set'],
    gcTime: 0,
    mutationFn: async (vars: { readonly key: string; readonly value: string }) =>
      rpc.request<SecretSetResponse>('secret.set', { key: vars.key, value: vars.value }),
  });

  const title = !fixedName ? 'Add a credential' : replacing ? `Replace ${name}` : `Add ${name}`;

  async function save(): Promise<void> {
    const key = nameInput.trim();
    const value = secretRef.current?.readAndClear() ?? '';

    let valid = true;
    if (!CREDENTIAL_KEY_PATTERN.test(key)) {
      setNameError('Use a name such as tavily.api_key: lowercase letters, digits, dots, _ and -.');
      valid = false;
    } else {
      setNameError(null);
    }
    if (value.length === 0) {
      setValueError('Paste the value to save.');
      valid = false;
    } else if (new TextEncoder().encode(value).length > CREDENTIAL_MAX_BYTES) {
      setValueError('The value must not exceed 8 KiB.');
      valid = false;
    } else {
      setValueError(null);
    }
    if (!valid) return;

    setSubmitError(null);
    try {
      await mutation.mutateAsync({ key, value });
      await queryClient.invalidateQueries({ queryKey: ['credentials', 'list'] });
      toasts?.add({ title: `Saved ${key}.`, tone: 'fulfilled' });
      onClose();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Couldn’t save the credential.');
    } finally {
      mutation.reset();
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void save();
  }

  return (
    <aside
      aria-labelledby={headingId}
      data-part="credential-panel"
      className="flex min-w-0 flex-[1_1_340px] flex-col gap-4 self-start rounded-frame border border-rule bg-surface p-5 lg:max-w-105"
    >
      <div className="flex items-center gap-2">
        <h2
          id={headingId}
          className="flex-1 type-engine text-lead font-semibold break-all text-ink"
        >
          {title}
        </h2>
        <Button
          size="sm"
          variant="quiet"
          icon="action.close"
          aria-label="Close"
          onPress={() => {
            secretRef.current?.readAndClear();
            onClose();
          }}
        />
      </div>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <TextField
          label="Name"
          voice="engine"
          isRequired
          isReadOnly={fixedName}
          value={nameInput}
          placeholder="site.password"
          onChange={(next) => {
            setNameInput(next);
            if (nameError !== null) setNameError(null);
          }}
          isInvalid={nameError !== null}
          errorMessage={nameError ?? undefined}
        />
        {/* Not `isRequired`: the value is uncontrolled, so the field would read as
            invalid before anything is typed. Save checks it instead. */}
        <SecretField
          label="Value"
          placeholder="Paste it here"
          fieldRef={secretRef}
          description={KEYCHAIN_SENTENCE}
          isInvalid={valueError !== null}
          errorMessage={valueError ?? undefined}
          onSubmit={() => {
            void save();
          }}
        />
        <p className="text-caption text-ink-2">
          Goals and workflows refer to it as{' '}
          <code data-part="reference" className="type-engine text-ink">
            {secretReference(nameInput)}
          </code>
        </p>
        {submitError === null ? null : (
          <p role="alert" className="text-caption text-signal-failed-ink">
            {submitError}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="submit" variant="primary" isDisabled={mutation.isPending}>
            {mutation.isPending ? 'Saving…' : 'Save'}
          </Button>
          <Button
            variant="secondary"
            onPress={() => {
              secretRef.current?.readAndClear();
              onClose();
            }}
          >
            Cancel
          </Button>
        </div>
      </form>
      <div className="flex flex-col gap-1.5">
        <code
          aria-label="The same command in a terminal"
          data-part="twin"
          className="flex items-center gap-2 rounded-chip border border-rule bg-sunken px-2.5 py-1.5 type-engine text-micro break-all text-ink-2"
        >
          <Icon name="action.command" size={16} />
          yantra secret set {nameInput.trim() === '' ? 'name' : nameInput.trim()}
        </code>
        <p className="text-micro text-ink-3">{TWIN_SENTENCE}</p>
      </div>
    </aside>
  );
}
