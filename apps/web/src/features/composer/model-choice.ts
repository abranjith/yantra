/**
 * The goal bar's model choice (FEAT-074, Interface Study 02 `Main`), as a pure
 * model: which model this run will use, what else can be chosen, and how a
 * choice becomes composer values.
 *
 * - The current choice comes from the composer's values and the host's
 *   effective options (`--provider`, `--model`), never from the registry's
 *   `default` flag: the `flag > env > profile > pinned default` chain already
 *   resolved it (memory: one default lives in one place).
 * - The **baseline** is the model that applies when nothing is set here. Under
 *   `--no-llm` the host leaves `--provider`/`--model` out of the effective
 *   options, so the baseline is read on its own, with no flags.
 * - Choosing what already applies sets nothing (the same rule as the Options
 *   drawer's segmented control), so the CLI twin stays as short as it can be.
 */

import type { EffectiveOptionView, ModelListRow } from '@yantra/protocol';

import type {
  ComposerField,
  ComposerModel,
  ComposerPath,
  ComposerValues,
  OptionValue,
} from './composer-model.js';

/** The registry attributes the model choice owns. */
export const MODEL_CHOICE_OPTIONS = ['provider', 'model', 'llm'] as const;

/** The flags the model choice owns, for errors shown under the goal bar. */
export const MODEL_CHOICE_FLAGS: readonly string[] = ['--provider', '--model', '--no-llm'];

/** Where a value comes from (the effective-options vocabulary). */
export type ModelSource = EffectiveOptionView['source'];

/** A model by provider and id. */
export interface ModelRef {
  readonly provider: string;
  readonly id: string;
}

/** The model that applies when nothing is set here, and where it comes from. */
export interface ModelBaseline extends ModelRef {
  readonly source: ModelSource;
}

/** What this run will use. */
export type CurrentModel =
  | {
      readonly kind: 'model';
      readonly provider: string;
      readonly id: string;
      readonly source: ModelSource;
    }
  /** `--no-llm`. */
  | { readonly kind: 'none' }
  /** Not resolved yet (the host has not answered), or no model is known at all. */
  | { readonly kind: 'unknown' };

/** One model the menu lists. */
export interface ModelEntry extends ModelRef {
  /** A stable menu key. */
  readonly key: string;
  /** Where its credential was found; null for a model the registry does not list. */
  readonly credential: ModelListRow['credential'] | null;
  /** Whether `profile.yaml` selects it (a registered row only). */
  readonly isDefault: boolean;
  /** For a model the registry does not list: why it is offered ("built-in default"). */
  readonly note: string | null;
}

/** See the module comment. */
export interface ModelChoiceState {
  /** False for Run and Resume, which take no model choice. */
  readonly visible: boolean;
  /** Whether No AI is offered (Ask and Research only). */
  readonly allowNone: boolean;
  readonly current: CurrentModel;
  readonly entries: readonly ModelEntry[];
  /** The menu key of the current choice: an entry's key, `none`, or null. */
  readonly selectedKey: string | null;
  /** Whether `--provider`, `--model` or `--no-llm` is set in the composer values. */
  readonly setHere: boolean;
}

/** The menu key of No AI. */
export const NONE_KEY = 'none';

/** Whether a user value is really set (an empty string or `false` is not). */
function isSet(value: OptionValue | undefined): boolean {
  if (value === undefined || value === false) return false;
  if (typeof value === 'string') return value.trim() !== '';
  return typeof value === 'boolean' || value.length > 0;
}

function fieldOf(model: ComposerModel, option: string): ComposerField | undefined {
  return model.fields.find((field) => field.optionName === option);
}

/** A field's value as a string: what was set here, else its effective value. */
function stringOf(field: ComposerField | undefined): {
  readonly text: string | null;
  readonly setHere: boolean;
} {
  if (field === undefined) return { text: null, setHere: false };
  if (typeof field.value === 'string' && field.value.trim() !== '') {
    return { text: field.value.trim(), setHere: true };
  }
  const effective = field.effective?.value;
  return {
    text: typeof effective === 'string' && effective !== '' ? effective : null,
    setHere: false,
  };
}

/** How a model the registry does not list is labelled, after where it comes from. */
export function sourceNote(source: ModelSource): string {
  switch (source.kind) {
    case 'default':
      return 'built-in default';
    case 'env':
      return `from ${source.name}`;
    case 'preference':
      return 'your preference';
    case 'config':
      return 'from your settings';
    case 'flag':
      return 'set for this run';
    case 'schedule':
      return 'from the schedule';
    case 'workflow':
      return 'from the workflow';
  }
}

function sameModel(a: ModelRef, b: ModelRef): boolean {
  // A model id with no known provider matches by id alone.
  return a.id === b.id && (a.provider === '' || b.provider === '' || a.provider === b.provider);
}

/** Whether `--no-llm` is set in `model`'s values. */
function noneSet(model: ComposerModel): boolean {
  return fieldOf(model, 'llm')?.value === true;
}

/**
 * The model choice for `model` in `path`; pure. `rows` are the registered
 * models (`read.model.list`); `baseline` is the model that applies with
 * nothing set (null while unknown).
 */
export function modelChoiceState(
  model: ComposerModel,
  rows: readonly ModelListRow[],
  path: ComposerPath,
  baseline: ModelBaseline | null = null,
): ModelChoiceState {
  const visible = path === 'ask' || path === 'research' || path === 'do';
  const allowNone = path === 'ask' || path === 'research';
  const setHere = MODEL_CHOICE_OPTIONS.some((option) => isSet(fieldOf(model, option)?.value));

  const entries: ModelEntry[] = rows.map((row, index) => ({
    key: `m${String(index)}`,
    provider: row.provider,
    id: row.id,
    credential: row.credential,
    isDefault: row.default,
    note: null,
  }));
  const addExtra = (ref: ModelRef, source: ModelSource): void => {
    if (entries.some((entry) => sameModel(entry, ref))) return;
    entries.push({
      key: `x${String(entries.length)}`,
      provider: ref.provider,
      id: ref.id,
      credential: null,
      isDefault: false,
      note: sourceNote(source),
    });
  };

  let current: CurrentModel;
  if (noneSet(model)) {
    current = { kind: 'none' };
  } else {
    const provider = stringOf(fieldOf(model, 'provider'));
    const id = stringOf(fieldOf(model, 'model'));
    const modelField = fieldOf(model, 'model');
    const idText = id.text ?? baseline?.id ?? null;
    if (idText === null) {
      current = { kind: 'unknown' };
    } else {
      const byId = rows.find((row) => row.id === idText);
      const source: ModelSource =
        id.setHere || provider.setHere
          ? { kind: 'flag' }
          : (modelField?.effective?.source ?? baseline?.source ?? { kind: 'default' });
      current = {
        kind: 'model',
        provider:
          provider.text ??
          (id.text === null ? baseline?.provider : undefined) ??
          byId?.provider ??
          '',
        id: idText,
        source,
      };
    }
  }

  // What applies with nothing set stays choosable, so a choice can always be undone.
  if (baseline !== null) addExtra(baseline, baseline.source);
  if (current.kind === 'model') addExtra(current, current.source);

  let selectedKey: string | null = null;
  if (current.kind === 'none') selectedKey = NONE_KEY;
  else if (current.kind === 'model') {
    const ref: ModelRef = current;
    selectedKey = entries.find((entry) => sameModel(entry, ref))?.key ?? null;
  }

  return { visible, allowNone, current, entries, selectedKey, setHere };
}

/** `values` without the model choice's own options. */
function withoutChoice(values: ComposerValues): Record<string, OptionValue> {
  const options = { ...values.options };
  for (const option of MODEL_CHOICE_OPTIONS) delete options[option];
  return options;
}

/**
 * Chooses `row`: sets `--provider` and `--model` and clears `--no-llm`. When
 * `row` is what applies with nothing set (`baseline`), it sets nothing.
 */
export function pickModel(
  values: ComposerValues,
  row: ModelRef,
  baseline: ModelRef | null,
): ComposerValues {
  const options = withoutChoice(values);
  if (baseline === null || !sameModel(row, baseline)) {
    if (row.provider !== '') options.provider = row.provider;
    options.model = row.id;
  }
  return { ...values, options };
}

/** Chooses No AI: sets `--no-llm` and clears `--provider` and `--model`. */
export function pickNone(values: ComposerValues): ComposerValues {
  return { ...values, options: { ...withoutChoice(values), llm: true } };
}

/**
 * The model that applies with nothing set, from an effective-options read with
 * no flags; the registry's selected row when the host names none (a profile
 * that defaults to no model).
 */
export function baselineOf(
  options: readonly EffectiveOptionView[] | null,
  rows: readonly ModelListRow[],
): ModelBaseline | null {
  const view = (name: string) => options?.find((item) => item.option === name);
  const id = view('model');
  const provider = view('provider');
  if (typeof id?.value === 'string' && id.value !== '') {
    const providerText =
      typeof provider?.value === 'string'
        ? provider.value
        : (rows.find((row) => row.id === id.value)?.provider ?? '');
    return { provider: providerText, id: id.value, source: id.source };
  }
  const selected = rows.find((row) => row.default);
  return selected === undefined
    ? null
    : {
        provider: selected.provider,
        id: selected.id,
        source: { kind: 'preference', key: 'agent.model' },
      };
}

/** The chip's words for `current`. */
export function currentLabel(current: CurrentModel): string {
  switch (current.kind) {
    case 'model':
      return current.id;
    case 'none':
      return 'No AI';
    case 'unknown':
      return 'Default model';
  }
}
