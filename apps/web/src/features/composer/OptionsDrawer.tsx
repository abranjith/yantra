/**
 * The Options drawer (FEAT-073 TASK-004, Interface Study 02
 * `Mission-composing`): the composer's options for this run only, in plain
 * words, grouped, each with where its value comes from.
 *
 * - A docked complementary panel, never modal: the goal stays editable.
 *   Opening moves focus to its heading; Esc or Close closes it and returns
 *   focus to the Options button.
 * - Groups and labels come from `option-groups.ts`; the shared model, browser
 *   and output options sit collapsed under "Model, browser and output" with a
 *   one-line summary of their effective values.
 * - Each row's source tag: "Default", "Your preference", "From <ENV>", or
 *   "Set here" with an Ion dot.
 * - Hover or focus on a row shows that option's flag as the command would
 *   carry it (`--depth 3`), formatted by `formatInvocation` itself.
 * - Reset clears every value set here.
 */

import { Link as RouterLink, useRouter } from '@tanstack/react-router';
import type { CommandInvocation } from '@yantra/protocol';
import { formatInvocation } from '@yantra/protocol/commands';
import {
  Button,
  Disclosure,
  DisclosurePanel,
  DisclosureTrigger,
  Icon,
  SegmentedControl,
  Switch,
  type TwinShell,
} from '@yantra/ui';
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';

import { displayInvocation, hostShell } from '../cockpit/cli-twin.js';

import {
  composerArgv,
  valueText,
  type ComposerField,
  type ComposerModel,
  type ComposerPath,
  type OptionValue,
} from './composer-model.js';
import { FieldRenderer } from './field-renderers.js';
import {
  OPTION_GROUP_ORDER,
  OPTION_GROUP_TITLES,
  placementOf,
  type OptionGroupId,
  type OptionPlacement,
} from './option-groups.js';

/** The id the Options button carries, so the drawer can hand focus back. */
export const OPTIONS_BUTTON_ID = 'composer-options-button';

/** The drawer's id, for the button's `aria-controls`. */
export const OPTIONS_DRAWER_ID = 'composer-options';

/** Most segments a choice may have and still be a segmented control. */
export const SEGMENTED_MAX = 4;

// ---------------------------------------------------------------------------
// Source tags
// ---------------------------------------------------------------------------

/** Where a field's value comes from, in the drawer's words. */
export interface SourceTag {
  readonly text: string;
  readonly tone: 'default' | 'inherited' | 'set';
}

/** The source tag of `field`. */
export function sourceTag(field: ComposerField): SourceTag {
  if (field.value !== undefined) return { text: 'Set here', tone: 'set' };
  const source = field.effective?.source;
  switch (source?.kind) {
    case undefined:
    case 'default':
      return { text: 'Default', tone: 'default' };
    case 'flag':
      return { text: 'Set here', tone: 'set' };
    case 'preference':
      return { text: 'Your preference', tone: 'inherited' };
    case 'env':
      return { text: `From ${source.name}`, tone: 'inherited' };
    case 'config':
      return { text: 'From your settings', tone: 'inherited' };
    case 'schedule':
      return { text: 'From the schedule', tone: 'inherited' };
    case 'workflow':
      return { text: 'From the workflow', tone: 'inherited' };
  }
}

function SourceTagView({ field }: { readonly field: ComposerField }): ReactNode {
  const tag = sourceTag(field);
  return (
    <span
      data-part="source"
      data-tone={tag.tone}
      className={`inline-flex items-center gap-1.5 text-micro ${
        tag.tone === 'set'
          ? 'font-semibold text-accent-ink'
          : tag.tone === 'inherited'
            ? 'text-ink-2'
            : 'text-ink-3'
      }`}
    >
      {tag.tone === 'set' ? (
        <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" />
      ) : null}
      {tag.text}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Flags, formatted by the CLI's own formatter
// ---------------------------------------------------------------------------

/** A field's value as it would be sent: what the user set, else the effective value. */
function shownValue(field: ComposerField): OptionValue | undefined {
  if (field.value !== undefined) return field.value;
  const effective = field.effective?.value;
  if (effective === null || effective === undefined) return undefined;
  if (typeof effective === 'boolean') return effective;
  if (Array.isArray(effective)) return effective.map(String);
  if (typeof effective === 'object') return undefined;
  return String(effective);
}

/** The invocation that carries only `field` with `value`, through the composer's own argv. */
function oneFlagInvocation(
  model: ComposerModel,
  field: ComposerField,
  value: OptionValue | undefined,
): CommandInvocation {
  const argv = composerArgv({
    ...model,
    positional: { ...model.positional, value: '' },
    fields: [{ ...field, value }],
    workflowParams: [],
  });
  return displayInvocation([model.commandPath[0]], argv);
}

/**
 * The flag text for `field` as the command would carry it, e.g. `--depth 3`,
 * cut from `formatInvocation` output: the same formatter the twin uses.
 * Empty when the field sends nothing (an unset switch).
 */
export function flagText(
  model: ComposerModel,
  field: ComposerField,
  value: OptionValue | undefined = shownValue(field),
  shell: TwinShell = hostShell(),
): string {
  const bare = formatInvocation(displayInvocation([model.commandPath[0]], []), shell);
  const full = formatInvocation(oneFlagInvocation(model, field, value), shell);
  if (!bare.ok || !full.ok) return '';
  return full.text.slice(bare.text.length).trim();
}

/**
 * Draws the formatted command with each changed flag wrapped in Ion ink. Only
 * spans are added: the text read back equals `text`, which stays the
 * `formatInvocation` output.
 */
export function highlightFlags(text: string, flags: readonly string[]): ReactNode {
  const wanted = flags.filter((flag) => flag.length > 0);
  if (wanted.length === 0) return text;
  const parts: ReactNode[] = [];
  let rest = text;
  let key = 0;
  for (;;) {
    let next: { at: number; flag: string } | null = null;
    for (const flag of wanted) {
      // A flag token starts after a space, so `--max-sources` never matches inside a value.
      const at = rest.indexOf(` ${flag}`);
      if (at !== -1 && (next === null || at < next.at)) next = { at: at + 1, flag };
    }
    if (next === null) break;
    parts.push(rest.slice(0, next.at));
    parts.push(
      <span key={key++} data-part="changed-flag" className="text-accent-ink">
        {next.flag}
      </span>,
    );
    rest = rest.slice(next.at + next.flag.length);
  }
  parts.push(rest);
  return <>{parts}</>;
}

/** The flags set here, formatted, in the order the field list (and argv) has them. */
export function changedFlags(model: ComposerModel, shell: TwinShell = hostShell()): string[] {
  return model.fields
    .filter((field) => field.value !== undefined)
    .map((field) => flagText(model, field, field.value, shell))
    .filter((flag) => flag.length > 0);
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

interface RowProps {
  readonly model: ComposerModel;
  readonly field: ComposerField;
  readonly placement: OptionPlacement;
  readonly templates: readonly string[];
  readonly error: string | undefined;
  readonly onChange: (value: OptionValue | undefined) => void;
}

/**
 * The choices of a field that fits a segmented control (an enum of at most
 * {@link SEGMENTED_MAX} values), or null. Registry numbers declare no upper
 * bound, so a number is never a closed range here.
 */
export function segmentChoices(field: ComposerField): readonly string[] | null {
  const input = field.inputKind;
  if (field.isSwitch || field.repeatable) return null;
  if (input.kind === 'enum') return input.choices.length <= SEGMENTED_MAX ? input.choices : null;
  return null;
}

function Row({ model, field, placement, templates, error, onChange }: RowProps): ReactNode {
  const labelId = useId();
  const tipId = useId();
  const flag = flagText(model, field);
  const shown = { ...field, label: placement.label, help: placement.help ?? '' };
  const choices = segmentChoices(field);
  const effective = field.effective?.value;
  const effectiveText =
    effective === null || effective === undefined || typeof effective === 'object'
      ? null
      : String(effective);

  let control: ReactNode;
  if (field.isSwitch) {
    const on = field.value === true;
    control = (
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <span id={labelId} className="text-caption font-semibold text-ink">
            {placement.label}
          </span>
          {placement.help === undefined ? null : (
            <span className="text-micro text-ink-2">{placement.help}</span>
          )}
          <SourceTagView field={field} />
        </div>
        <Switch
          aria-labelledby={labelId}
          aria-describedby={tipId}
          // An inverted switch reads the positive way round: on = the flag is absent.
          isSelected={placement.inverted === true ? !on : on}
          onChange={(selected) => {
            const flagOn = placement.inverted === true ? !selected : selected;
            onChange(flagOn ? true : undefined);
          }}
        >
          <span className="sr-only">{placement.label}</span>
        </Switch>
      </div>
    );
  } else if (choices !== null) {
    const current = typeof field.value === 'string' ? field.value : effectiveText;
    control = (
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex flex-col gap-0.5">
          <span id={labelId} className="text-caption font-semibold text-ink">
            {placement.label}
          </span>
          {placement.help === undefined ? null : (
            <span className="text-micro text-ink-2">{placement.help}</span>
          )}
          <SourceTagView field={field} />
        </div>
        <SegmentedControl
          aria-labelledby={labelId}
          aria-describedby={tipId}
          options={choices.map((choice) => ({ id: choice, label: choice }))}
          value={current}
          onChange={(next) => {
            // Choosing the value that already applies sets nothing here.
            onChange(next === effectiveText && field.value === undefined ? undefined : next);
          }}
        />
      </div>
    );
  } else {
    control = (
      <div className="flex flex-col gap-1">
        <FieldRenderer
          field={shown}
          templates={templates}
          showEffective={false}
          labelSize="caption"
          onChange={onChange}
          {...(error === undefined ? {} : { error })}
        />
        <SourceTagView field={field} />
      </div>
    );
  }
  return (
    <div
      data-part="option-row"
      data-field={field.flag}
      className="group relative flex flex-col gap-1"
    >
      {control}
      {flag === '' ? null : (
        <span
          id={tipId}
          role="tooltip"
          data-part="flag"
          className="pointer-events-none absolute end-0 -top-7 z-10 hidden rounded-control bg-ink px-2 py-1 type-engine text-micro whitespace-nowrap text-bg group-focus-within:block group-hover:block"
        >
          {flag}
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The drawer
// ---------------------------------------------------------------------------

const PREFERENCES_LINK = 'font-semibold text-accent-ink underline';

/** Settings › Preferences; a plain link where no router is mounted (a bare composer). */
function PreferencesLink(): ReactNode {
  const router = useRouter({ warn: false }) as ReturnType<typeof useRouter> | null;
  return router === null ? (
    <a href="/settings/preferences" className={PREFERENCES_LINK}>
      Settings › Preferences
    </a>
  ) : (
    <RouterLink to="/settings/preferences" className={PREFERENCES_LINK}>
      Settings › Preferences
    </RouterLink>
  );
}

export interface OptionsDrawerProps {
  readonly path: ComposerPath;
  /** The mode's name, for the heading ("Research options"). */
  readonly modeLabel: string;
  readonly model: ComposerModel;
  readonly templates: readonly string[];
  readonly errorFor: (flag: string) => string | undefined;
  readonly onChange: (field: ComposerField, value: OptionValue | undefined) => void;
  readonly onReset: () => void;
  readonly onClose: () => void;
}

/** The placed fields of `model`, by group, in drawer order. */
export function groupFields(
  path: ComposerPath,
  model: ComposerModel,
): ReadonlyMap<OptionGroupId, readonly { field: ComposerField; placement: OptionPlacement }[]> {
  const groups = new Map<OptionGroupId, { field: ComposerField; placement: OptionPlacement }[]>();
  if (path === 'resume') return groups;
  for (const field of model.fields) {
    const placement = placementOf(path, field.optionName, field.flag);
    if (placement === null) continue;
    groups.set(placement.group, [...(groups.get(placement.group) ?? []), { field, placement }]);
  }
  return groups;
}

/** See the module comment. */
export function OptionsDrawer({
  path,
  modeLabel,
  model,
  templates,
  errorFor,
  onChange,
  onReset,
  onClose,
}: OptionsDrawerProps): ReactNode {
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  useEffect(() => {
    heading.current?.focus();
  }, []);
  const close = (): void => {
    onClose();
    document.getElementById(OPTIONS_BUTTON_ID)?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    close();
  };
  const changed = model.fields.filter((field) => field.value !== undefined).length;
  const groups = groupFields(path, model);
  const advanced = groups.get('model') ?? [];
  const summary = advanced
    .filter(({ field }) => field.effective !== null && field.effective.value !== null)
    .slice(0, 3)
    .map(
      ({ field, placement }) =>
        `${placement.label}: ${valueText(field, field.effective?.value ?? null)}`,
    )
    .join(' · ');
  const rows = (items: readonly { field: ComposerField; placement: OptionPlacement }[]) =>
    items.map(({ field, placement }) => (
      <Row
        key={field.flag}
        model={model}
        field={field}
        placement={placement}
        templates={templates}
        error={errorFor(field.flag)}
        onChange={(value) => {
          onChange(field, value);
        }}
      />
    ));

  return (
    <aside
      id={OPTIONS_DRAWER_ID}
      aria-labelledby={headingId}
      data-part="options-drawer"
      onKeyDown={onKeyDown}
      className="flex min-w-0 flex-col gap-6 border-rule bg-surface px-6 py-6 lg:border-s"
    >
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2
            ref={heading}
            id={headingId}
            tabIndex={-1}
            className="type-section text-ink focus-visible:outline-2 focus-visible:outline-accent"
          >
            {modeLabel} options
          </h2>
          <p className="text-caption text-ink-2">
            For this run only.{' '}
            <span data-part="changed-count" className="font-semibold text-ink">
              {changed} changed
            </span>
          </p>
        </div>
        <Button variant="quiet" size="sm" isDisabled={changed === 0} onPress={onReset}>
          Reset
        </Button>
        <Button variant="quiet" size="sm" aria-label="Close options" onPress={close}>
          <Icon name="action.close" size={16} />
        </Button>
      </div>

      {OPTION_GROUP_ORDER.filter((group) => group !== 'model').map((group) => {
        const items = groups.get(group) ?? [];
        if (items.length === 0) return null;
        return (
          <section
            key={group}
            aria-labelledby={`${headingId}-${group}`}
            className="flex flex-col gap-4"
          >
            <h3
              id={`${headingId}-${group}`}
              data-part="group-title"
              className="text-body font-semibold text-ink"
            >
              {OPTION_GROUP_TITLES[group]}
            </h3>
            {rows(items)}
          </section>
        );
      })}

      {advanced.length === 0 ? null : (
        <Disclosure>
          <DisclosureTrigger headingLevel={3}>
            <span className="flex min-w-0 flex-col items-start gap-0.5 text-start">
              <span>{OPTION_GROUP_TITLES.model}</span>
              {summary === '' ? null : (
                <span
                  data-part="group-summary"
                  data-group="model"
                  className="text-caption font-normal wrap-break-word text-ink-2"
                >
                  {summary}
                </span>
              )}
            </span>
          </DisclosureTrigger>
          <DisclosurePanel>
            <div className="flex flex-col gap-4 pt-3">{rows(advanced)}</div>
          </DisclosurePanel>
        </Disclosure>
      )}

      <p className="text-caption text-ink-2">
        To change these for every run, use <PreferencesLink />.
      </p>
    </aside>
  );
}
