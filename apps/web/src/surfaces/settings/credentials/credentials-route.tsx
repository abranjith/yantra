import { useQuery } from '@tanstack/react-query';
import type { CredentialListResult, CredentialRow } from '@yantra/protocol';
import { Button, cn, Icon } from '@yantra/ui';
import { useEffect, useState, type ReactNode } from 'react';

import { PageHeader } from '../../../app/shell/PageHeader.js';
import { useRpc } from '../../../host/app-rpc.js';

import { CredentialPanel } from './credential-panel.js';
import { RemoveCredentialDialog } from './remove-credential-dialog.js';

/** The page's sentence under its title. */
export const CREDENTIALS_INTRO =
  'Kept in your system keychain. Once saved, a value is never shown again: not to you, not in a log, and never to a model.';

const SEARCH_NAMES: Readonly<Record<string, string>> = {
  tavily: 'Tavily',
  brave: 'Brave',
  google: 'Google',
  duckduckgo: 'DuckDuckGo',
};

/** What a credential is for, from the configuration that refers to it. */
export function purposeWords(row: CredentialRow): string {
  const parts = row.referenced_by.map((reference) => {
    if (reference.kind === 'model') {
      return `Your model provider (${reference.id}) · used by Ask, Research and Do`;
    }
    return `${SEARCH_NAMES[reference.id] ?? reference.id} search`;
  });
  return parts.length === 0 ? 'Your own' : [...new Set(parts)].join('; ');
}

/** Whether a value is saved for the row, and where. */
function stateOf(row: CredentialRow): 'saved' | 'env' | 'missing' {
  if (row.source === 'keychain') return 'saved';
  if (row.source === 'env') return 'env';
  return 'missing';
}

function envName(row: CredentialRow): string | null {
  for (const reference of row.referenced_by) {
    if (reference.ref.kind === 'env') return reference.ref.name;
  }
  return null;
}

/** Which panel is open: a row's name, a new credential, or none. */
type PanelState = { readonly name: string | undefined } | null;

export interface CredentialsSurfaceProps {
  /** `?add=<name>`: open the panel on that credential. */
  readonly addKey?: string | undefined;
}

/**
 * Settings › Credentials (`/settings/credentials`; FEAT-071 TASK-002, laid
 * out as Interface Study 02 `Settings-credentials` in FEAT-073 TASK-013).
 *
 * - One row per credential name: its purpose, then "Protected" when a value
 *   is saved, the environment variable it comes from, or "Not saved" for a
 *   name the configuration refers to with no value.
 * - Replace, Add and "Add a credential" open the side panel; Remove asks first.
 * - Values are never read back. The panel keeps FEAT-071's guarantees.
 */
export function CredentialsSurface({ addKey }: CredentialsSurfaceProps): ReactNode {
  const rpc = useRpc();
  const [panel, setPanel] = useState<PanelState>(addKey === undefined ? null : { name: addKey });
  const [removeTarget, setRemoveTarget] = useState<CredentialRow | null>(null);

  useEffect(() => {
    if (addKey !== undefined) setPanel({ name: addKey });
  }, [addKey]);

  const query = useQuery({
    queryKey: ['credentials', 'list'],
    queryFn: () => rpc.request<CredentialListResult>('secret.list', {}),
  });

  const data = query.data;
  const available = data?.available ?? false;
  const rows = data?.rows ?? [];
  const panelRow =
    panel?.name === undefined ? undefined : rows.find((row) => row.key === panel.name);

  return (
    <section className="flex max-w-275 flex-col gap-6">
      <PageHeader
        title="Credentials"
        path="/settings/credentials"
        eyebrow={null}
        description={CREDENTIALS_INTRO}
        actions={
          <Button
            variant="primary"
            isDisabled={!available}
            onPress={() => {
              setPanel({ name: undefined });
            }}
          >
            Add a credential
          </Button>
        }
      />

      {query.isError ? (
        <p
          role="alert"
          className="rounded-frame border border-rule bg-surface p-4 text-caption text-signal-failed-ink"
        >
          {query.error instanceof Error ? query.error.message : 'Couldn’t load credentials.'}
        </p>
      ) : null}

      {data !== undefined && !available ? (
        <div
          role="alert"
          className="rounded-frame border border-signal-partial bg-surface p-4 text-caption text-ink"
        >
          <p className="font-semibold">The system keychain is not available</p>
          <p className="mt-1 text-ink-2">
            {data.remedy ?? 'Turn on your system keychain to save or remove credentials.'}
          </p>
        </div>
      ) : null}

      {query.isLoading ? <p className="text-caption text-ink-2">Loading credentials…</p> : null}

      <div className="flex flex-wrap items-start gap-5">
        {data === undefined ? null : rows.length === 0 ? (
          <p className="min-w-0 flex-[999_1_480px] rounded-frame border border-rule bg-surface px-4 py-3 text-ink-2">
            No credentials yet. Add one, and refer to it as{' '}
            <code className="type-engine">{'${secret:<name>}'}</code>.
          </p>
        ) : (
          <ul
            aria-label="Credentials"
            className="min-w-0 flex-[999_1_480px] rounded-frame border border-rule bg-surface"
          >
            {rows.map((row) => {
              const state = stateOf(row);
              const editing = panel !== null && panel.name === row.key;
              return (
                <li
                  key={row.key}
                  data-credential={row.key}
                  data-state={state}
                  className={cn(
                    'flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-rule px-4.5 py-4 first:border-t-0',
                    editing ? 'bg-accent-soft' : '',
                  )}
                >
                  <div className="min-w-0 flex-[1_1_220px]">
                    <p className="type-engine text-body font-semibold break-all text-ink">
                      {row.key}
                    </p>
                    <p data-part="purpose" className="text-caption text-ink-2">
                      {purposeWords(row)}
                    </p>
                  </div>
                  {state === 'saved' ? (
                    <span
                      data-part="protected-value"
                      role="img"
                      aria-label={`Protected value for ${row.key}`}
                      className="inline-flex items-center gap-1.5 rounded-chip border border-rule bg-sunken px-2.5 py-1 text-caption font-semibold text-ink-2"
                    >
                      <Icon name="glyph.protected" size={16} />
                      Protected
                    </span>
                  ) : state === 'env' ? (
                    <span className="inline-flex items-center gap-1.5 rounded-chip border border-rule px-2.5 py-1 text-caption text-ink-2">
                      From{' '}
                      <span className="type-engine text-ink">
                        {envName(row) ?? 'the environment'}
                      </span>
                    </span>
                  ) : (
                    <span
                      data-part="not-saved"
                      className="inline-flex items-center rounded-chip border border-dashed border-rule-strong px-2.5 py-1 text-caption text-ink-3"
                    >
                      Not saved
                    </span>
                  )}
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      isDisabled={!available}
                      onPress={() => {
                        setPanel({ name: row.key });
                      }}
                    >
                      {state === 'saved' ? 'Replace' : 'Add'}
                    </Button>
                    {state === 'saved' ? (
                      <Button
                        size="sm"
                        variant="quiet"
                        isDisabled={!available}
                        onPress={() => {
                          setRemoveTarget(row);
                        }}
                      >
                        Remove
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {panel === null || !available ? null : (
          <CredentialPanel
            key={panel.name ?? '(new)'}
            name={panel.name}
            replacing={panelRow?.source === 'keychain'}
            onClose={() => {
              setPanel(null);
            }}
          />
        )}
      </div>

      <RemoveCredentialDialog
        row={removeTarget}
        onClose={() => {
          setRemoveTarget(null);
        }}
      />
    </section>
  );
}
