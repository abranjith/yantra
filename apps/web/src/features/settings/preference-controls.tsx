/**
 * One control per preference kind (FEAT-073 TASK-012):
 *
 * - enum with 4 or fewer values: a segmented control;
 * - enum with more: a Drshya `Select`;
 * - boolean: a `Switch`;
 * - duration, integer or string: a text field with an example placeholder,
 *   saved on Enter or when it loses focus;
 * - string_list: comma-separated entry with removable chips;
 * - nullable: a "Clear" action beside the field.
 *
 * A control reports the raw `prefs set` value it wants; the page saves it.
 */

import type { PreferenceCatalogEntry } from '@yantra/protocol';
import { Button, SegmentedControl, Select, Switch, TextField } from '@yantra/ui';
import { useEffect, useState, type Key, type ReactNode } from 'react';

/** The control a preference gets. */
export type PreferenceControlKind = 'segmented' | 'select' | 'switch' | 'text' | 'tags';

/** The most values a segmented control shows before it becomes a select. */
export const SEGMENTED_MAX = 4;

/** See the module comment. */
export function controlFor(
  entry: Pick<PreferenceCatalogEntry, 'kind' | 'values'>,
): PreferenceControlKind {
  switch (entry.kind) {
    case 'enum':
      return (entry.values?.length ?? 0) <= SEGMENTED_MAX ? 'segmented' : 'select';
    case 'boolean':
      return 'switch';
    case 'string_list':
      return 'tags';
    default:
      return 'text';
  }
}

/** A value as `prefs set` takes it on the command line. */
export function rawValue(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) return value.map(String).join(',');
  return scalarText(value);
}

/** A scalar as text; anything else as JSON. */
function scalarText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value) ?? '';
}

function listOf(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

export interface PreferenceControlProps {
  readonly entry: PreferenceCatalogEntry;
  /** The value shown: the confirmed one, or the one being saved. */
  readonly value: unknown;
  readonly pending: boolean;
  /** Saves `raw` (the `prefs set` value); `shown` is what the control shows meanwhile. */
  readonly onCommit: (raw: string, shown: unknown) => void;
}

/** A text field that saves on Enter or blur, when its text changed. */
function TextControl({ entry, value, pending, onCommit }: PreferenceControlProps): ReactNode {
  const current = value === null || value === undefined ? '' : scalarText(value);
  const [draft, setDraft] = useState(current);
  useEffect(() => {
    setDraft(current);
  }, [current]);
  const commit = (): void => {
    const next = draft.trim();
    if (next === current) return;
    if (next === '' && entry.nullable) {
      onCommit('null', null);
      return;
    }
    if (next === '') {
      setDraft(current);
      return;
    }
    onCommit(next, entry.kind === 'integer' && /^\d+$/u.test(next) ? Number(next) : next);
  };
  return (
    <div className="flex items-center gap-2">
      <TextField
        label={entry.label}
        labelHidden
        voice={entry.kind === 'string' ? 'body' : 'engine'}
        className="w-56 max-w-full"
        {...(entry.example === undefined ? {} : { placeholder: `For example ${entry.example}` })}
        value={draft}
        isDisabled={pending}
        onChange={setDraft}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit();
          if (event.key === 'Escape') setDraft(current);
        }}
      />
      {entry.nullable && value !== null && value !== undefined ? (
        <Button
          size="sm"
          variant="quiet"
          isDisabled={pending}
          onPress={() => {
            onCommit('null', null);
          }}
        >
          Clear
        </Button>
      ) : null}
    </div>
  );
}

/** Removable chips plus comma-separated entry. */
function TagsControl({ entry, value, pending, onCommit }: PreferenceControlProps): ReactNode {
  const tags = listOf(value);
  const [draft, setDraft] = useState('');
  const add = (): void => {
    const added = draft
      .split(',')
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0 && !tags.includes(tag));
    setDraft('');
    if (added.length === 0) return;
    const next = [...tags, ...added];
    onCommit(next.join(','), next);
  };
  return (
    <div className="flex max-w-md flex-col gap-2">
      {tags.length === 0 ? null : (
        <ul aria-label={entry.label} className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <li
              key={tag}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-rule-strong pr-1 pl-2.5 text-caption text-ink"
            >
              {tag}
              <Button
                size="sm"
                variant="quiet"
                icon="action.close"
                aria-label={`Remove ${tag}`}
                isDisabled={pending}
                className="size-6"
                onPress={() => {
                  const next = tags.filter((item) => item !== tag);
                  onCommit(next.join(','), next);
                }}
              />
            </li>
          ))}
        </ul>
      )}
      <TextField
        label={`Add to ${entry.label}`}
        labelHidden
        className="w-56 max-w-full"
        placeholder={
          entry.example === undefined ? 'Add, separated by commas' : `Add, such as ${entry.example}`
        }
        value={draft}
        isDisabled={pending}
        onChange={setDraft}
        onBlur={add}
        onKeyDown={(event) => {
          if (event.key === 'Enter') add();
        }}
      />
    </div>
  );
}

/** See the module comment. */
export function PreferenceControl(props: PreferenceControlProps): ReactNode {
  const { entry, value, pending, onCommit } = props;
  const options = (entry.values ?? []).map((choice) => ({ id: choice.value, label: choice.label }));
  switch (controlFor(entry)) {
    case 'segmented':
      return (
        <SegmentedControl
          aria-label={entry.label}
          options={options}
          value={typeof value === 'string' ? value : null}
          isDisabled={pending}
          onChange={(next) => {
            if (next !== value) onCommit(next, next);
          }}
        />
      );
    case 'select':
      return (
        <Select
          label={entry.label}
          labelHidden
          size="sm"
          className="w-48"
          options={options}
          selectedKey={typeof value === 'string' ? value : null}
          isDisabled={pending}
          onSelectionChange={(key: Key | null) => {
            if (key !== null && key !== value) onCommit(String(key), String(key));
          }}
        />
      );
    case 'switch':
      return (
        <Switch
          isSelected={value === true}
          isDisabled={pending}
          onChange={(selected) => {
            onCommit(String(selected), selected);
          }}
        >
          <span className="sr-only">{entry.label}</span>
        </Switch>
      );
    case 'tags':
      return <TagsControl {...props} />;
    case 'text':
      return <TextControl {...props} />;
  }
}
