/**
 * The composer (FEAT-067 TASK-010): pick a mode, say what to do, see the
 * options that command actually honors with their effective values, and
 * submit.
 *
 * - Goal first (Interface Study 02, FEAT-073): one goal bar holds the goal,
 *   the mode switch (Ask, Research, Do, Run, a radio group), Options and
 *   Start; each mode keeps what was typed in it.
 * - The positional input (goal, topic, query) is the user's plain voice.
 * - "Options" opens the generated fields; each shows its effective value and
 *   where it came from until the user sets it.
 * - The CLI twin is always shown: with no goal yet it ends in a dimmed `"…"`
 *   and Copy is off. Start is off until the command can run (a goal is
 *   entered, a workflow and its required params are given, no value is
 *   invalid); `Ctrl/⌘+Enter` then says what is missing. Start asks first when
 *   a dangerous option is in use.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { EffectiveOptions, MissionContext } from '@yantra/protocol';
import { Button, Dialog, TextField } from '@yantra/ui';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { useRpc } from '../../host/app-rpc.js';
import { InvocationTwin } from '../cockpit/cli-twin.js';

import {
  buildComposerModel,
  canSubmit,
  composerArgv,
  toInvocation,
  type ComposerModel,
  type ComposerPath,
  type ComposerValues,
  type OptionValue,
} from './composer-model.js';
import { DoBlocked, useProviderReadiness } from './do-readiness.js';
import { effectiveQuery, PROBE_OPERAND } from './effective-options.js';
import { GoalBar, MODE_PLACEHOLDERS } from './GoalBar.js';
import { MODEL_CHOICE_FLAGS, MODEL_CHOICE_OPTIONS } from './model-choice.js';
import { ModelChoice } from './ModelChoice.js';
import type { ModeOption } from './ModeSwitch.js';
import { placementOf } from './option-groups.js';
import { OptionsDrawer, changedFlags, highlightFlags } from './OptionsDrawer.js';
import { WorkflowParamsFields, WorkflowPicker } from './run-mode.js';

/** The modes the switch offers, in order; `resume` arrives only through Run again. */
export const COMPOSER_MODES: readonly ModeOption[] = [
  { path: 'ask', label: 'Ask' },
  { path: 'research', label: 'Research' },
  { path: 'do', label: 'Do' },
  { path: 'run', label: 'Run' },
];

const POSITIONAL_LABEL: Readonly<Record<ComposerPath, string>> = {
  ask: 'Question',
  research: 'Topic',
  do: 'Goal',
  run: 'Workflow',
  resume: 'Run ID',
};

const EMPTY: ComposerValues = { positional: '', options: {} };

/** What a submit hands over: the model and the effective values shown right then. */
export interface ComposerSubmission {
  readonly model: ComposerModel;
  readonly effective: EffectiveOptions | null;
  readonly cwd: string;
}

export interface ComposerProps {
  readonly initialPath?: ComposerPath;
  readonly initialValues?: Partial<Record<ComposerPath, ComposerValues>>;
  /** Submits once; resolves when the host has answered (TASK-011). */
  readonly onSubmit?: (submission: ComposerSubmission) => Promise<void>;
  /** A refusal to show inline under Submit (TASK-011). */
  readonly submitError?: string | null;
  /** Mode-specific content under the positional input (Run's workflow params, TASK-012). */
  readonly renderExtras?: (
    path: ComposerPath,
    values: ComposerValues,
    set: (next: ComposerValues) => void,
  ) => ReactNode;
  /** Why a mode cannot submit now (Do without a provider, TASK-012). */
  readonly blockedReason?: (path: ComposerPath) => ReactNode | null;
  /** The id of the page heading that names the composer. */
  readonly labelledBy?: string;
  /**
   * Where the Options drawer docks (beside the page's goal column); without
   * one it opens under the composer.
   */
  readonly drawerSlot?: HTMLElement | null;
}

/** Renders the drawer into its docking slot, or in place. */
function placeDrawer(drawer: ReactNode, slot: HTMLElement | null): ReactNode {
  return slot === null ? drawer : createPortal(drawer, slot);
}

/** The host defaults for composing (home directory, platform). */
export function useMissionContext() {
  const rpc = useRpc();
  return useQuery({
    queryKey: ['mission-context'],
    queryFn: () => rpc.request<MissionContext>('read.mission_context'),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

function useEffectiveOptions(path: ComposerPath, argv: readonly string[], cwd: string | null) {
  const rpc = useRpc();
  return useQuery({
    ...effectiveQuery(rpc, path, argv, cwd),
    enabled: cwd !== null,
    // Shown while the next values load; never submitted (see `submit`).
    placeholderData: (previous) => previous,
  });
}

function useTemplates(): readonly string[] {
  const rpc = useRpc();
  const result = useQuery({
    queryKey: ['templates'],
    queryFn: () => rpc.request<{ value: unknown }>('read.template.list', {}),
    staleTime: 30_000,
  });
  const items = (result.data?.value as { items?: unknown } | undefined)?.items;
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => (item as { name?: unknown }).name)
    .filter((name): name is string => typeof name === 'string');
}

/** One mode's form. */
function ComposerBody({
  path,
  values,
  setValues,
  cwd,
  props,
}: {
  readonly path: ComposerPath;
  readonly values: ComposerValues;
  readonly setValues: (next: ComposerValues) => void;
  readonly cwd: string | null;
  readonly props: ComposerProps & {
    readonly modes: readonly ModeOption[];
    readonly onPathChange: (path: ComposerPath) => void;
  };
}): ReactNode {
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const templates = useTemplates();
  // Options resolve independently of the operand, so typing the goal reads nothing.
  // The probe is the submitted command with a stand-in operand. It is built
  // with the last resolved values, because which options apply depends on the
  // resolved mode (an option hidden in one mode is not in the argv).
  const [known, setKnown] = useState<EffectiveOptions | null>(null);
  // A mode change starts that mode's form state fresh (what was typed is kept
  // by the parent). The form is not remounted: the mode switch inside it keeps
  // keyboard focus while the arrow keys move the choice.
  const [stateFor, setStateFor] = useState(path);
  if (stateFor !== path) {
    setStateFor(path);
    setSubmitted(false);
    setConfirming(false);
    setKnown(null);
  }
  const probe = useMemo(
    () =>
      composerArgv(
        buildComposerModel({
          path,
          values: { ...values, positional: PROBE_OPERAND },
          effective: known,
        }),
      ),
    [path, values, known],
  );
  const effective = useEffectiveOptions(path, probe, cwd);
  useEffect(() => {
    if (effective.data !== undefined && !effective.isPlaceholderData) setKnown(effective.data);
  }, [effective.data, effective.isPlaceholderData]);
  const rpc = useRpc();
  const queryClient = useQueryClient();
  const model = buildComposerModel({ path, values, effective: effective.data ?? null });
  const errorFor = (field: string): string | undefined =>
    submitted || field !== 'positional'
      ? model.errors.find((error) => error.field === field)?.message
      : undefined;
  const setOption = (attribute: string, value: OptionValue | undefined): void => {
    const options = { ...values.options };
    if (value === undefined) delete options[attribute];
    else options[attribute] = value;
    setValues({ ...values, options });
  };
  const readiness = useProviderReadiness(probe, cwd, path === 'do');
  const notReady =
    path === 'do' && readiness.data !== undefined && !readiness.data.ready ? readiness.data : null;
  const blocked =
    notReady === null ? (props.blockedReason?.(path) ?? null) : <DoBlocked readiness={notReady} />;
  const positionalError = errorFor('positional');
  const shownErrors = new Map(
    model.errors
      .filter(
        (error) =>
          submitted || (error.field !== 'positional' && !error.field.startsWith('params.')),
      )
      .map((error) => [error.field, error.message]),
  );

  // A ref, not state: two presses in one tick must not both get through.
  const inFlight = useRef(false);
  const submit = async (): Promise<void> => {
    if (cwd === null || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      // The drift baseline must be resolved for exactly these options, never a
      // placeholder from a previous keystroke (D13).
      const submitted = composerArgv({
        ...model,
        positional: { ...model.positional, value: PROBE_OPERAND },
      });
      const exact = await queryClient
        .fetchQuery(effectiveQuery(rpc, path, submitted, cwd))
        .catch(() => null);
      await props.onSubmit?.({ model, effective: exact, cwd });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  // A problem with the model choice (e.g. a template with No AI) shows under
  // the goal bar and holds Start: the CLI refuses that combination outright,
  // even where the registry words the relation as advice.
  const modelError = model.errors.find(
    (error) =>
      MODEL_CHOICE_FLAGS.includes(error.field) ||
      (error.related ?? []).some((flag) => MODEL_CHOICE_FLAGS.includes(flag)),
  )?.message;
  const press = (): void => {
    setSubmitted(true);
    if (!canSubmit(model) || modelError !== undefined || blocked !== null || busy) return;
    if (model.dangers.length > 0) setConfirming(true);
    else void submit();
  };

  // Only what the drawer places: the model chip's flags show on the chip itself.
  const changedCount =
    path === 'resume'
      ? 0
      : model.fields.filter(
          (field) =>
            field.value !== undefined && placementOf(path, field.optionName, field.flag) !== null,
        ).length;
  const [optionsOpen, setOptionsOpen] = useState(false);
  const placeholder = model.positional.value.trim() === '';
  const twin = cwd === null ? null : toInvocation(model, { invocationId: 'composer-preview', cwd });

  return (
    <form
      // The composer validates with the CLI's own grammars and words, not the browser's.
      noValidate
      className="flex flex-col gap-3.5"
      data-composer={path}
      onSubmit={(event) => {
        event.preventDefault();
        press();
      }}
    >
      <GoalBar
        modes={props.modes}
        path={path}
        onPathChange={props.onPathChange}
        changedCount={changedCount}
        optionsOpen={optionsOpen}
        onOptions={() => {
          setOptionsOpen((open) => !open);
        }}
        onStart={press}
        busy={busy}
        // Start waits for what only the user can supply (the goal, a workflow,
        // a required param, a valid value); every such reason is an empty
        // required field or an error already shown. Ctrl/⌘+Enter still runs
        // `press()`, which names what is missing.
        startDisabled={blocked !== null || !canSubmit(model) || modelError !== undefined}
        modelChoice={
          <ModelChoice path={path} model={model} values={values} setValues={setValues} cwd={cwd} />
        }
        modelError={modelError}
      >
        {path === 'run' ? (
          <>
            <WorkflowPicker values={values} setValues={setValues} errors={shownErrors} />
            <WorkflowParamsFields values={values} setValues={setValues} errors={shownErrors} />
          </>
        ) : (
          <TextField
            label={POSITIONAL_LABEL[path]}
            labelHidden
            appearance="bare"
            placeholder={MODE_PLACEHOLDERS[path]}
            multiline={path !== 'resume'}
            rows={3}
            voice={path === 'resume' ? 'engine' : 'body'}
            isRequired={model.positional.required}
            value={values.positional}
            onChange={(next) => {
              setValues({ ...values, positional: next });
            }}
            {...(positionalError === undefined
              ? {}
              : { isInvalid: true, errorMessage: positionalError })}
          />
        )}
        {props.renderExtras?.(path, values, setValues)}
      </GoalBar>
      {twin === null ? null : (
        <InvocationTwin
          invocation={twin}
          variant="bar"
          label="The same command in a terminal"
          placeholderOperand={placeholder}
          renderCommand={(text) => highlightFlags(text, changedFlags(model))}
        />
      )}
      {optionsOpen
        ? placeDrawer(
            <OptionsDrawer
              path={path}
              modeLabel={props.modes.find((mode) => mode.path === path)?.label ?? path}
              model={model}
              templates={templates}
              errorFor={errorFor}
              onChange={(field, value) => {
                setOption(field.optionName, value);
              }}
              onReset={() => {
                // The drawer resets what it shows; the model choice stays on its chip.
                const kept = Object.fromEntries(
                  Object.entries(values.options).filter(([name]) =>
                    (MODEL_CHOICE_OPTIONS as readonly string[]).includes(name),
                  ),
                );
                setValues({ ...values, options: kept });
              }}
              onClose={() => {
                setOptionsOpen(false);
              }}
            />,
            props.drawerSlot ?? null,
          )
        : null}
      {blocked === null ? null : <div data-part="blocked">{blocked}</div>}
      {props.submitError === undefined || props.submitError === null ? null : (
        <p role="alert" className="text-signal-failed-ink">
          {props.submitError}
        </p>
      )}
      {confirming ? (
        <Dialog
          title="Start with these options?"
          role="alertdialog"
          isOpen
          onOpenChange={(open) => {
            if (!open) setConfirming(false);
          }}
        >
          {({ close }) => (
            <>
              <ul className="flex flex-col gap-1 text-ink-2">
                {model.dangers.map((danger) => (
                  <li key={danger.flag ?? 'command'}>
                    {danger.flag === null ? (
                      ''
                    ) : (
                      <span className="type-engine">{danger.flag}: </span>
                    )}
                    {danger.reason}
                  </li>
                ))}
              </ul>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" autoFocus onPress={close}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  onPress={() => {
                    close();
                    void submit();
                  }}
                >
                  Start
                </Button>
              </div>
            </>
          )}
        </Dialog>
      ) : null}
    </form>
  );
}

/** See the module comment. */
export function Composer(props: ComposerProps): ReactNode {
  const context = useMissionContext();
  const [path, setPath] = useState<ComposerPath>(props.initialPath ?? 'ask');
  const [values, setValuesFor] = useState<Partial<Record<ComposerPath, ComposerValues>>>(
    props.initialValues ?? {},
  );
  const cwd = context.data?.home ?? null;
  const modes =
    path === 'resume'
      ? [...COMPOSER_MODES, { path: 'resume' as const, label: 'Resume' }]
      : COMPOSER_MODES;
  return (
    <section
      {...(props.labelledBy === undefined
        ? { 'aria-label': 'Start a run' }
        : { 'aria-labelledby': props.labelledBy })}
      className="flex flex-col gap-4"
      data-part="composer"
    >
      <ComposerBody
        path={path}
        values={values[path] ?? EMPTY}
        setValues={(next) => {
          setValuesFor((all) => ({ ...all, [path]: next }));
        }}
        cwd={cwd}
        props={{ ...props, modes, onPathChange: setPath }}
      />
    </section>
  );
}
