/**
 * Where each composer option sits in the Options drawer, in plain words
 * (FEAT-073 TASK-004, Interface Study 02 `Mission-composing`).
 *
 * Every registry option of `ask`, `research`, `do` and `run`, by attribute
 * name, is either placed (a group, a plain label, optional help) or excluded
 * with its reason. The completeness test walks the registry, so an option
 * added to a command without a place here fails until someone decides where
 * it goes. The CLI's own help text is never shown here: these labels are the
 * app's words for the same flags.
 */

import type { KnownDeadOption } from '@yantra/protocol/commands';
import {
  APP_OPTION_EXEMPTIONS,
  COMMAND_REGISTRY,
  KNOWN_DEAD_OPTIONS,
  expandOptions,
  findLeaf,
} from '@yantra/protocol/commands';

/** The drawer's sections, in order. */
export type OptionGroupId = 'scope' | 'result' | 'sources' | 'limits' | 'model';

export const OPTION_GROUP_ORDER: readonly OptionGroupId[] = [
  'scope',
  'result',
  'sources',
  'limits',
  'model',
];

/** Section headings (FEAT-074: every group folds; Model and browser starts folded). */
export const OPTION_GROUP_TITLES: Readonly<Record<OptionGroupId, string>> = {
  scope: 'Scope',
  result: 'Result',
  sources: 'Sources',
  limits: 'Limits',
  model: 'Model and browser',
};

/** An option placed in the drawer. */
export interface OptionPlacement {
  readonly group: OptionGroupId;
  readonly label: string;
  readonly help?: string;
  /**
   * The switch reads the positive way round (Study 02 "Read pages in the
   * browser" for `--no-browse`): on means the flag is absent.
   */
  readonly inverted?: boolean;
}

/** An option the drawer leaves out, and why. */
export interface OptionExclusion {
  readonly excluded: string;
}

export type OptionPlace = OptionPlacement | OptionExclusion;

/** The commands the drawer serves. */
export type DrawerCommand = 'ask' | 'research' | 'do' | 'run';

export const DRAWER_COMMANDS: readonly DrawerCommand[] = ['ask', 'research', 'do', 'run'];

function exemption(long: string): OptionExclusion {
  const found = APP_OPTION_EXEMPTIONS.find((item) => item.long === long);
  if (found === undefined) throw new Error(`no app exemption for ${long}`);
  return { excluded: found.reason };
}

const OUTPUT_ONLY: OptionExclusion = {
  excluded: 'Output-only: it shapes what a terminal prints, and the app shows the result itself.',
};

/** The goal bar's model chip owns these (FEAT-074), so the drawer leaves them out. */
const IN_MODEL_CHOICE: OptionExclusion = { excluded: 'In the goal bar’s model choice.' };

/** Placements shared by every command that has the option. */
const SHARED: Readonly<Record<string, OptionPlace>> = {
  // In the goal bar.
  provider: IN_MODEL_CHOICE,
  model: IN_MODEL_CHOICE,
  llm: IN_MODEL_CHOICE,
  // Model and browser.
  thinking: { group: 'model', label: 'Thinking level' },
  authSecret: {
    group: 'model',
    label: 'Model key reference',
    help: 'A saved credential name, never the key itself.',
  },
  screenshots: { group: 'model', label: 'Take no screenshots' },
  browser: { group: 'model', label: 'Browser' },
  browserPath: { group: 'model', label: 'Browser program' },
  cache: { group: 'model', label: 'Skip the cache' },
  // Limits.
  maxDuration: { group: 'limits', label: 'Time limit' },
  maxTokens: { group: 'limits', label: 'Most model tokens' },
  toolTimeout: { group: 'limits', label: 'Time limit for one step' },
  toolRetries: { group: 'limits', label: 'Retries after a failed step' },
  confirmTimeout: {
    group: 'limits',
    label: 'How long to wait for your answer',
    help: 'If nobody answers in time, the step is not taken.',
  },
  turnTimeout: { group: 'limits', label: 'Thinking time for one turn' },
  fetchTimeout: { group: 'limits', label: 'Time limit for one page (ms)' },
  pipelineTimeout: { group: 'limits', label: 'Time limit without a model' },
  maxLlmCalls: { group: 'limits', label: 'Most model calls' },
  // Result.
  length: { group: 'result', label: 'Length' },
  template: { group: 'result', label: 'Shape the Brief with a template' },
  // Sources.
  searchProvider: {
    group: 'sources',
    label: 'Search with',
    help: 'Automatic tries Tavily, then Brave, then DuckDuckGo.',
  },
  // Excluded everywhere.
  json: exemption('--json'),
  open: exemption('--open'),
  color: exemption('--no-color'),
  detail: OUTPUT_ONLY,
  format: OUTPUT_ONLY,
  debug: { excluded: 'Output-only: debug logging goes to the worker log, not the result.' },
};

/** Per-command placements that differ from or add to {@link SHARED}. */
const BY_COMMAND: Readonly<Record<DrawerCommand, Readonly<Record<string, OptionPlace>>>> = {
  ask: {
    maxSources: { group: 'scope', label: 'Most sources to read' },
    limit: { group: 'scope', label: 'Sources to consider' },
  },
  research: {
    depth: { group: 'scope', label: 'Research hops', help: 'More hops follow leads further.' },
    maxSources: { group: 'scope', label: 'Most sources to gather' },
    browse: {
      group: 'sources',
      label: 'Read pages in the browser',
      help: 'Read-only. Off fetches pages without a browser.',
      inverted: true,
    },
    perQueryLimit: { group: 'sources', label: 'Results to consider per search' },
  },
  do: {
    allowHost: {
      group: 'scope',
      label: 'Only work on these sites',
      help: 'One site per line; anything else is refused.',
    },
    saveAs: {
      group: 'result',
      label: 'Save as a workflow',
      help: 'On success, the path taken is saved to run again with no model.',
    },
  },
  run: {
    params: { excluded: 'Run mode fills it from the workflow’s declared params.' },
    paramsFile: { group: 'scope', label: 'Parameters file' },
  },
};

function deadReason(command: DrawerCommand, long: string): string | null {
  const dead = KNOWN_DEAD_OPTIONS.find(
    (item: KnownDeadOption) => item.command === command && item.option === long,
  );
  return dead === undefined
    ? null
    : `A known dead control on \`${command}\` (${dead.kind}): ${dead.evidence}`;
}

/** Where `attribute` of `command` sits, or null when nobody has decided. */
export function placeOf(
  command: DrawerCommand,
  attribute: string,
  long: string,
): OptionPlace | null {
  const dead = deadReason(command, long);
  if (dead !== null) return { excluded: dead };
  return BY_COMMAND[command][attribute] ?? SHARED[attribute] ?? null;
}

/** The placement of an option shown in the drawer, or null when it is excluded. */
export function placementOf(
  command: DrawerCommand,
  attribute: string,
  long: string,
): OptionPlacement | null {
  const place = placeOf(command, attribute, long);
  return place === null || 'excluded' in place ? null : place;
}

/** Every registry option of `command` with its place (for the completeness test). */
export function registryPlaces(command: DrawerCommand): readonly {
  readonly attribute: string;
  readonly long: string;
  readonly place: OptionPlace | null;
}[] {
  const entry = findLeaf([command]);
  if (entry === undefined) return [];
  return expandOptions(entry, COMMAND_REGISTRY.option_groups).map((option) => ({
    attribute: option.attribute,
    long: option.long,
    place: placeOf(command, option.attribute, option.long),
  }));
}
