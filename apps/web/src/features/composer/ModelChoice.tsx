/**
 * The goal bar's model chip (FEAT-074, Interface Study 02 `Main`): which model
 * this run will use, chosen beside the mode switch.
 *
 * - Opens on the model that applies with nothing set (your default) and lists
 *   the registered models, No AI where the mode can run without one, and a way
 *   to add a model.
 * - A choice changes the composer's values, so the CLI twin, the effective
 *   options and Start follow exactly as they do for a drawer option.
 * - With a choice set here, the chip takes the Ion "set here" treatment.
 * - A failed model list never blocks composing: the chip still names the
 *   model that applies, and the menu says what went wrong.
 */

import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import type { EffectiveOptions, ModelListResult, ModelListRow } from '@yantra/protocol';
import { APP_READ_SCHEMAS } from '@yantra/protocol/parity';
import { Button, Icon, Menu, MenuItem, MenuSection, MenuSeparator, MenuTrigger } from '@yantra/ui';
import type { ReactNode } from 'react';

import { useRpc } from '../../host/app-rpc.js';
import { browserNav } from '../../host/browser-nav.js';

import type { ComposerModel, ComposerPath, ComposerValues } from './composer-model.js';
import { effectiveQuery, PROBE_OPERAND } from './effective-options.js';
import {
  NONE_KEY,
  baselineOf,
  currentLabel,
  modelChoiceState,
  pickModel,
  pickNone,
  type ModelEntry,
} from './model-choice.js';

/** Where "Add a model" goes: Settings › Models with its Add form open. */
export const ADD_MODEL_HREF = '/settings/models?do=model%20add';

const ADD_KEY = 'add';

/**
 * Study 02's chip is narrower than a small button, so the goal bar's row
 * still holds the modes, the chip, Options and Start at the composer's width.
 */
export const CHIP_CLASSES = 'ps-2.75 pe-2.25';

/** The set-here look shared with the Options button's changed state. */
export const SET_HERE_CLASSES = 'border-accent bg-accent/12 text-accent-ink';

/** What `read.model.list` gave: the registered models, or why there are none. */
export interface ModelsRead {
  readonly rows: readonly ModelListRow[];
  readonly error: string | null;
  readonly loading: boolean;
}

/** The registered models (`read.model.list`), under the `['models']` key. */
export function useModels(): ModelsRead {
  const rpc = useRpc();
  const result = useQuery({
    queryKey: ['models'],
    queryFn: async () => {
      const read = await rpc.request<{ value: unknown }>('read.model.list', {});
      if (!APP_READ_SCHEMAS.ModelListResult.safeParse(read.value).success) {
        throw new Error('yantra model list --json printed a document this app does not recognize.');
      }
      return (read.value as ModelListResult).rows;
    },
    staleTime: 30_000,
  });
  return {
    rows: result.data ?? [],
    error: result.error === null ? null : result.error.message,
    loading: result.isPending,
  };
}

/** The model that applies here with no flag set (a read shared with the composer's probe). */
function useBaselineOptions(path: ComposerPath, cwd: string | null, enabled: boolean) {
  const rpc = useRpc();
  const result = useQuery<EffectiveOptions>({
    ...effectiveQuery(rpc, path, [PROBE_OPERAND], cwd),
    enabled: enabled && cwd !== null,
  });
  return result.data?.options ?? null;
}

/** The meta line under a listed model. */
function EntryMeta({ entry }: { readonly entry: ModelEntry }): ReactNode {
  if (entry.note !== null) {
    return <>{entry.provider === '' ? entry.note : `${entry.provider} · ${entry.note}`}</>;
  }
  return (
    <>
      {entry.provider}
      {entry.isDefault ? ' · your default' : null}
      {entry.credential === 'absent' ? (
        <span className="text-signal-partial-ink"> · no key saved</span>
      ) : null}
    </>
  );
}

/** The single key of a selection, or null. */
function onlyKey(selection: 'all' | Iterable<string | number>): string | null {
  if (selection === 'all') return null;
  const [key] = [...selection];
  return key === undefined ? null : String(key);
}

export interface ModelChoiceProps {
  readonly path: ComposerPath;
  readonly model: ComposerModel;
  readonly values: ComposerValues;
  readonly setValues: (next: ComposerValues) => void;
  /** The working directory the options resolve from; null until known. */
  readonly cwd: string | null;
}

/** See the module comment. */
export function ModelChoice({ path, model, values, setValues, cwd }: ModelChoiceProps): ReactNode {
  const router = useRouter({ warn: false }) as ReturnType<typeof useRouter> | null;
  const models = useModels();
  const visible = path === 'ask' || path === 'research' || path === 'do';
  const baseline = baselineOf(useBaselineOptions(path, cwd, visible), models.rows);
  const state = modelChoiceState(model, models.rows, path, baseline);
  if (!state.visible) return null;
  const label = currentLabel(state.current);

  const choose = (key: string | null): void => {
    if (key === null) return;
    if (key === NONE_KEY) {
      setValues(pickNone(values));
      return;
    }
    const entry = state.entries.find((item) => item.key === key);
    if (entry !== undefined) setValues(pickModel(values, entry, baseline));
  };
  const addModel = (): void => {
    if (router === null) browserNav.assign(ADD_MODEL_HREF);
    else void router.navigate({ href: ADD_MODEL_HREF });
  };
  const modelKeys =
    state.selectedKey === null || state.selectedKey === NONE_KEY ? [] : [state.selectedKey];

  return (
    <MenuTrigger>
      <Button
        variant="secondary"
        size="sm"
        data-part="model-choice"
        data-set-here={state.setHere ? 'true' : undefined}
        aria-label={`Model for this run: ${label}`}
        className={state.setHere ? `${CHIP_CLASSES} ${SET_HERE_CLASSES}` : CHIP_CLASSES}
      >
        <Icon name="glyph.model" size={16} />
        <span className="type-engine text-micro font-medium">{label}</span>
        <Icon name="nav.chevronDown" size={16} />
      </Button>
      <Menu
        aria-label="Model for this run"
        className="w-75"
        onAction={(key) => {
          if (String(key) === ADD_KEY) addModel();
        }}
      >
        <MenuSection
          title="Model for this run"
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={modelKeys}
          onSelectionChange={(selection) => {
            choose(onlyKey(selection));
          }}
        >
          {state.entries.map((entry) => (
            <MenuItem
              key={entry.key}
              id={entry.key}
              labelClassName="type-engine text-caption"
              description={<EntryMeta entry={entry} />}
            >
              {entry.id}
            </MenuItem>
          ))}
          {models.error === null ? null : (
            <MenuItem
              id="models-error"
              isDisabled
              description={models.error}
              className="text-signal-failed-ink"
            >
              The model list could not be read.
            </MenuItem>
          )}
        </MenuSection>
        {state.allowNone ? <MenuSeparator /> : null}
        {state.allowNone ? (
          <MenuSection
            aria-label="Without a model"
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={state.selectedKey === NONE_KEY ? [NONE_KEY] : []}
            onSelectionChange={(selection) => {
              choose(onlyKey(selection));
            }}
          >
            <MenuItem id={NONE_KEY} description="Search and extract only, no model">
              No AI
            </MenuItem>
          </MenuSection>
        ) : null}
        <MenuSeparator />
        <MenuSection aria-label="More models">
          <MenuItem id={ADD_KEY} icon="action.add" className="font-semibold text-accent-ink">
            Add a model in Settings › Models
          </MenuItem>
        </MenuSection>
      </Menu>
    </MenuTrigger>
  );
}
