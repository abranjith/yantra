/**
 * Settings › Preferences (FEAT-073 TASK-012, Interface Study 02
 * `Settings-preferences`): every preference from the protocol catalog, by
 * section, each with its control, where its value came from, and its twin.
 *
 * - Values come from `yantra profile --json` (`read.profile`).
 * - A change runs `yantra prefs set <key> <value>` through `command.invoke`.
 *   The control shows the new value as pending, then the confirmed one; on
 *   failure the old value comes back and the command's message shows under
 *   the row.
 * - Theme and panels apply at once through the existing `prefs.changed` path.
 * - The model and its provider live on Settings › Models.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link as RouterLink } from '@tanstack/react-router';
import type {
  CommandResultMessage,
  InvocationSummary,
  PreferenceCatalogEntry,
  PreferenceGroup,
  PreferenceRow,
  ProfileResult,
} from '@yantra/protocol';
import { createInvocationId, findLeaf } from '@yantra/protocol/commands';
import {
  PREFERENCE_CATALOG,
  PREFERENCE_GROUP_LABELS,
  PREFERENCE_GROUPS,
} from '@yantra/protocol/preferences';
import { Button, cn, Dialog, DialogTrigger, type TwinShell } from '@yantra/ui';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { PageHeader } from '../../app/shell/PageHeader.js';
import { GeneratedForm } from '../../generated/GeneratedForm.js';
import { readDocument, readFailure } from '../../generated/read-document.js';
import { useRpc, type AppRpc } from '../../host/app-rpc.js';
import { hostShell, twinText } from '../cockpit/cli-twin.js';

import { PreferenceControl, rawValue } from './preference-controls.js';

const ENTRIES: readonly PreferenceCatalogEntry[] = PREFERENCE_CATALOG;

/** The page's sentence under its title. */
export const PREFERENCES_INTRO =
  'How Yantra behaves for you. Changes save at once, and a run can still override any of them in its options.';

function jsonEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Where a value came from, in words. */
export function sourceWords(row: PreferenceRow | undefined, entry: PreferenceCatalogEntry): string {
  if (row === undefined) return 'Default';
  if (row.source === 'learned') return 'Learned from your runs';
  return jsonEqual(row.value, entry.default) ? 'Default' : 'Set by you';
}

/** The row's twin: `yantra prefs set <key> <value>`, for `shell` (the computer's own by default). */
export function prefsTwinText(key: string, value: unknown, shell: TwinShell = hostShell()): string {
  return twinText(['prefs'], ['set', key, rawValue(value)], shell);
}

/** The sections in page order, each with the preferences it shows here. */
export function preferenceSections(): readonly {
  readonly group: PreferenceGroup;
  readonly entries: readonly PreferenceCatalogEntry[];
}[] {
  return PREFERENCE_GROUPS.map((group) => ({
    group,
    entries: ENTRIES.filter((entry) => entry.group === group && entry.surface === undefined),
  })).filter((section) => section.entries.length > 0);
}

/** A failed result in words. */
function failureWords(outcome: CommandResultMessage): string {
  if (outcome.type === 'error') {
    return [outcome.message, outcome.remediation].filter((part) => part !== null).join(' ');
  }
  const text = outcome.text?.trim() ?? '';
  return text === '' ? `It stopped with exit code ${String(outcome.exit_code)}.` : text;
}

/**
 * Runs `yantra prefs set <key> <raw>` on a worker and waits for its result.
 *
 * @returns null on success, else what went wrong.
 */
export function setPreference(rpc: AppRpc, key: string, raw: string): Promise<string | null> {
  const invocationId = createInvocationId();
  return new Promise((resolve) => {
    let settled = false;
    const finish = (problem: string | null): void => {
      if (settled) return;
      settled = true;
      offResult();
      offChanged();
      resolve(problem);
    };
    const offResult = rpc.on('invocation.result', (params) => {
      if (params.invocation_id !== invocationId) return;
      const outcome = params.outcome as CommandResultMessage;
      finish(outcome.exit_code === 0 ? null : failureWords(outcome));
    });
    const offChanged = rpc.on('invocation.changed', (params) => {
      const summary = params as unknown as InvocationSummary;
      if (summary.invocation_id !== invocationId || summary.result === null) return;
      // The result notice carries the message; this only keeps a missed one
      // from leaving the row pending.
      const exitCode = summary.result.exit_code;
      setTimeout(() => {
        finish(exitCode === 0 ? null : `It stopped with exit code ${String(exitCode)}.`);
      }, 1_000);
    });
    rpc
      .request<InvocationSummary>('command.invoke', {
        invocation: {
          invocation_id: invocationId,
          path: ['prefs'],
          argv: ['set', key, raw],
          cwd: '/',
        },
        displayed_effective: { settings: [], content: [] },
      })
      .catch((error: unknown) => {
        finish(error instanceof Error ? error.message : String(error));
      });
  });
}

/** One preference's row. */
function PreferenceItem({
  entry,
  row,
  focused,
}: {
  readonly entry: PreferenceCatalogEntry;
  readonly row: PreferenceRow | undefined;
  readonly focused: boolean;
}): ReactNode {
  const rpc = useRpc();
  const client = useQueryClient();
  const labelId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<{ readonly shown: unknown } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const confirmed = row === undefined ? entry.default : row.value;
  const shown = pending === null ? confirmed : pending.shown;

  useEffect(() => {
    const element = ref.current;
    if (focused && element !== null && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'center' });
    }
  }, [focused]);

  const commit = (raw: string, next: unknown): void => {
    setPending({ shown: next });
    setProblem(null);
    void setPreference(rpc, entry.key, raw).then(async (failure) => {
      if (failure !== null) {
        setPending(null);
        setProblem(failure);
        return;
      }
      await client.invalidateQueries({ queryKey: ['profile'] });
      setPending(null);
    });
  };

  return (
    <div
      ref={ref}
      data-preference={entry.key}
      data-pending={pending !== null}
      className={cn(
        'group flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-rule px-4.5 py-3.5 first:border-t-0',
        focused ? 'bg-accent-soft' : '',
      )}
    >
      <div className="min-w-0 flex-[1_1_300px]">
        <p id={labelId} className="text-body font-semibold text-ink">
          {entry.label}
        </p>
        <p className="text-caption text-ink-2">{entry.help}</p>
        <p
          data-part="source"
          className={cn(
            'mt-0.5 inline-flex items-center gap-1.5 text-micro font-semibold',
            sourceWords(row, entry) === 'Default' ? 'text-ink-3' : 'text-accent-ink',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'size-1.5 rounded-full',
              sourceWords(row, entry) === 'Default' ? 'bg-rule-strong' : 'bg-accent',
            )}
          />
          {pending === null ? sourceWords(row, entry) : 'Saving…'}
        </p>
      </div>
      <div aria-labelledby={labelId} role="group">
        <PreferenceControl
          entry={entry}
          value={shown}
          pending={pending !== null}
          onCommit={commit}
        />
      </div>
      {problem === null ? null : (
        <p role="alert" className="basis-full text-caption text-signal-failed-ink">
          {problem}
        </p>
      )}
      <code
        aria-label="The same command in a terminal"
        data-part="twin"
        className="hidden basis-full items-center gap-2 rounded-chip border border-rule bg-sunken px-2.5 py-1.5 type-engine text-micro break-all text-ink-2 group-focus-within:flex group-hover:flex"
      >
        {prefsTwinText(entry.key, shown)}
      </code>
    </div>
  );
}

/** The `yantra prefs` form, for actions this page does not draw (`?do=prefs`). */
function PrefsAction({ defaultOpen }: { readonly defaultOpen: boolean }): ReactNode {
  const command = findLeaf(['prefs']);
  if (command === undefined) return null;
  return (
    <DialogTrigger defaultOpen={defaultOpen}>
      <Button size="sm" variant="quiet">
        Other preference actions
      </Button>
      <Dialog title="Preferences">
        <GeneratedForm command={command} cwd="/" />
      </Dialog>
    </DialogTrigger>
  );
}

/** See the module comment. */
export function PreferencesView({
  focus,
  openAction,
}: {
  /** `?focus=<key>`: the preference to bring into view. */
  readonly focus?: string | undefined;
  /** `?do=prefs`: open the `prefs` form at once. */
  readonly openAction?: string | undefined;
}): ReactNode {
  const rpc = useRpc();
  const profile = useQuery({
    queryKey: ['profile'],
    queryFn: async () => (await readDocument(rpc, { method: 'read.profile' })) as ProfileResult,
  });
  const rows = new Map((profile.data?.preferences ?? []).map((row) => [row.key, row]));
  return (
    <div className="flex max-w-215 flex-col gap-6.5">
      <PageHeader
        title="Preferences"
        path="/settings/preferences"
        eyebrow={null}
        description={PREFERENCES_INTRO}
      />
      {profile.isPending ? (
        <p role="status" className="text-ink-2">
          Loading…
        </p>
      ) : profile.isError ? (
        <p role="alert" className="text-signal-failed-ink">
          Couldn’t read your preferences. {readFailure(profile.error)}
        </p>
      ) : (
        <div data-part="preferences" className="flex flex-col gap-6.5">
          {preferenceSections().map((section) => (
            <section
              key={section.group}
              aria-label={PREFERENCE_GROUP_LABELS[section.group]}
              data-group={section.group}
              className="flex flex-col gap-2"
            >
              <h2 className="type-label text-ink-3">{PREFERENCE_GROUP_LABELS[section.group]}</h2>
              <div className="rounded-frame border border-rule bg-surface">
                {section.entries.map((entry) => (
                  <PreferenceItem
                    key={entry.key}
                    entry={entry}
                    row={rows.get(entry.key)}
                    focused={focus === entry.key}
                  />
                ))}
              </div>
            </section>
          ))}
          <p className="text-caption text-ink-2">
            The model and its provider are set in{' '}
            <RouterLink to="/settings/models" className="font-semibold text-accent-ink">
              Settings › Models
            </RouterLink>
            .
          </p>
        </div>
      )}
      <div>
        <PrefsAction defaultOpen={openAction === 'prefs'} />
      </div>
    </div>
  );
}
