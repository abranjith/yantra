/**
 * The preference catalog (FEAT-073 TASK-012): for every `yantra prefs` key,
 * its Preferences section, plain label and help, kind, allowed values, and
 * whether it is a sensitive grant.
 *
 * Pure data, safe in the browser (`@yantra/protocol/preferences`). Core builds
 * its enum schemas from {@link preferenceValues}, so the app's choices and
 * `prefs set` validation cannot drift. Duration grammar stays in core: the
 * app shows the error `prefs set` returns.
 */

/** The Preferences sections, in page order. */
export const PREFERENCE_GROUPS = [
  'appearance',
  'results',
  'agent',
  'privacy',
  'region',
  'personalization',
] as const;
export type PreferenceGroup = (typeof PREFERENCE_GROUPS)[number];

/** A section's heading. */
export const PREFERENCE_GROUP_LABELS: Readonly<Record<PreferenceGroup, string>> = {
  appearance: 'Appearance',
  results: 'Results',
  agent: 'Agent',
  privacy: 'Privacy',
  region: 'Region',
  personalization: 'Personalization',
};

/** How a preference's value is entered. */
export type PreferenceKind = 'enum' | 'boolean' | 'duration' | 'integer' | 'string' | 'string_list';

/** One allowed value of an enum preference. */
export interface PreferenceValue {
  readonly value: string;
  readonly label: string;
}

/** One preference key. */
export interface PreferenceCatalogEntry {
  readonly key: string;
  readonly group: PreferenceGroup;
  /** Plain words, 60 characters at most. */
  readonly label: string;
  /** One plain sentence, 160 characters at most. */
  readonly help: string;
  readonly kind: PreferenceKind;
  /** Required for `enum`, absent otherwise. */
  readonly values?: readonly PreferenceValue[];
  /** Whether `prefs set <key> null` clears it. */
  readonly nullable: boolean;
  /** A `context.*` grant: shown under Privacy with its consequence stated. */
  readonly sensitive: boolean;
  /** The built-in value, as `yantra profile --json` reports it. */
  readonly default: string | number | boolean | null | readonly string[];
  /** An example for a text field's placeholder. */
  readonly example?: string;
  /** Set on another page instead of Preferences. */
  readonly surface?: 'models';
}

/** Every preference key, in page order within its section. */
export const PREFERENCE_CATALOG = [
  {
    key: 'ui.theme',
    group: 'appearance',
    label: 'Theme',
    help: 'System follows your computer’s setting.',
    kind: 'enum',
    values: [
      { value: 'system', label: 'System' },
      { value: 'light', label: 'Light' },
      { value: 'dark', label: 'Dark' },
    ],
    nullable: false,
    sensitive: false,
    default: 'system',
  },
  {
    key: 'ui.surfaces',
    group: 'appearance',
    label: 'Panels over the live view',
    help: 'Glass lets the page show through. Solid is plainer and easier to read.',
    kind: 'enum',
    values: [
      { value: 'glass', label: 'Glass' },
      { value: 'solid', label: 'Solid' },
    ],
    nullable: false,
    sensitive: false,
    default: 'glass',
  },
  {
    key: 'defaults.length',
    group: 'results',
    label: 'Length of a Brief',
    help: 'How long Ask and Research answers are.',
    kind: 'enum',
    values: [
      { value: 'short', label: 'Short' },
      { value: 'medium', label: 'Medium' },
      { value: 'long', label: 'Long' },
    ],
    nullable: false,
    sensitive: false,
    default: 'medium',
  },
  {
    key: 'defaults.detail',
    group: 'results',
    label: 'Detail in the terminal',
    help: 'How much a run prints when you start it from a terminal.',
    kind: 'enum',
    values: [
      { value: 'overview', label: 'Overview' },
      { value: 'standard', label: 'Standard' },
      { value: 'full', label: 'Full' },
    ],
    nullable: false,
    sensitive: false,
    default: 'standard',
  },
  {
    key: 'defaults.search_provider',
    group: 'results',
    label: 'Search with',
    help: 'Automatic picks from the search providers you have set up.',
    kind: 'enum',
    values: [
      { value: 'auto', label: 'Automatic' },
      { value: 'google', label: 'Google' },
      { value: 'duckduckgo', label: 'DuckDuckGo' },
      { value: 'brave', label: 'Brave' },
      { value: 'tavily', label: 'Tavily' },
    ],
    nullable: false,
    sensitive: false,
    default: 'auto',
  },
  {
    key: 'agent.provider',
    group: 'agent',
    label: 'Model provider',
    help: 'Who runs the model. Empty uses the provider from your configuration.',
    kind: 'string',
    nullable: true,
    sensitive: false,
    default: null,
    example: 'anthropic',
    surface: 'models',
  },
  {
    key: 'agent.model',
    group: 'agent',
    label: 'Model',
    help: 'Which model a run uses. Empty uses the model from your configuration.',
    kind: 'string',
    nullable: true,
    sensitive: false,
    default: null,
    example: 'claude-sonnet-5-5',
    surface: 'models',
  },
  {
    key: 'agent.thinking',
    group: 'agent',
    label: 'Thinking',
    help: 'How much the model thinks first, in your provider’s words. More is slower and costs more. Empty uses its default.',
    kind: 'string',
    nullable: true,
    sensitive: false,
    default: null,
    example: 'medium',
  },
  {
    key: 'agent.confirm_timeout',
    group: 'agent',
    label: 'Wait for my answer',
    help: 'How long a run waits for your consent before it stops safely.',
    kind: 'duration',
    nullable: false,
    sensitive: false,
    default: '3m',
    example: '3m',
  },
  {
    key: 'agent.tool_timeout',
    group: 'agent',
    label: 'Time limit for each step',
    help: 'A step that takes longer is stopped and may be retried.',
    kind: 'duration',
    nullable: false,
    sensitive: false,
    default: '3m',
    example: '3m',
  },
  {
    key: 'agent.turn_timeout',
    group: 'agent',
    label: 'Time limit for each model turn',
    help: 'A model turn that takes longer is stopped. At least 10 seconds.',
    kind: 'duration',
    nullable: false,
    sensitive: false,
    default: '2m',
    example: '2m',
  },
  {
    key: 'agent.max_duration',
    group: 'agent',
    label: 'Time limit for a run',
    help: 'A run that takes longer stops and keeps what it found.',
    kind: 'duration',
    nullable: false,
    sensitive: false,
    default: '15m',
    example: '15m',
  },
  {
    key: 'agent.max_tokens',
    group: 'agent',
    label: 'Token budget for a run',
    help: 'A run that uses more model tokens than this stops and keeps what it found.',
    kind: 'integer',
    nullable: false,
    sensitive: false,
    default: 2_000_000,
    example: '2000000',
  },
  {
    key: 'agent.tool_retries',
    group: 'agent',
    label: 'Retries for a failed step',
    help: 'How many times a failed step is tried again before the run gives up on it.',
    kind: 'integer',
    nullable: false,
    sensitive: false,
    default: 3,
    example: '3',
  },
  {
    key: 'agent.research_browse',
    group: 'agent',
    label: 'Read pages in the browser during research',
    help: 'Read-only. Off fetches pages without a browser.',
    kind: 'boolean',
    nullable: false,
    sensitive: false,
    default: true,
  },
  {
    key: 'context.location',
    group: 'privacy',
    label: 'Share my city when a goal needs it',
    help: 'Only when a goal needs it, such as “near me”. Never your exact position. Off keeps your city out of every run.',
    kind: 'boolean',
    nullable: false,
    sensitive: true,
    default: true,
  },
  {
    key: 'context.screenshots',
    group: 'privacy',
    label: 'Let the model see screenshots',
    help: 'Sends raw, unmasked page screenshots to your model provider, protected fields included. Saved captures need no grant.',
    kind: 'boolean',
    nullable: false,
    sensitive: true,
    default: false,
  },
  {
    key: 'locale.city',
    group: 'region',
    label: 'City',
    help: 'The city Yantra shares when you allow it and a goal needs it.',
    kind: 'string',
    nullable: true,
    sensitive: false,
    default: null,
    example: 'Bengaluru',
  },
  {
    key: 'locale.region',
    group: 'region',
    label: 'Region',
    help: 'A wider area, such as a state or country, for results that depend on it.',
    kind: 'string',
    nullable: true,
    sensitive: false,
    default: null,
    example: 'Karnataka',
  },
  {
    key: 'locale.units',
    group: 'region',
    label: 'Units',
    help: 'For distances, weights and temperatures in results.',
    kind: 'enum',
    values: [
      { value: 'metric', label: 'Metric' },
      { value: 'imperial', label: 'Imperial' },
    ],
    nullable: false,
    sensitive: false,
    default: 'metric',
  },
  {
    key: 'personalization.enabled',
    group: 'personalization',
    label: 'Personalize results',
    help: 'Uses your interests and shops below to shape results. Off leaves them out of every run.',
    kind: 'boolean',
    nullable: false,
    sensitive: false,
    default: true,
  },
  {
    key: 'personalization.interests',
    group: 'personalization',
    label: 'Interests',
    help: 'Topics Yantra may lean towards when a goal leaves room.',
    kind: 'string_list',
    nullable: false,
    sensitive: false,
    default: [],
    example: 'cycling',
  },
  {
    key: 'personalization.favorite_retailers',
    group: 'personalization',
    label: 'Shops you prefer',
    help: 'Shops Yantra may check first when a goal is about buying something.',
    kind: 'string_list',
    nullable: false,
    sensitive: false,
    default: [],
    example: 'shop.example',
  },
] as const satisfies readonly PreferenceCatalogEntry[];

/** A catalog key. */
export type CatalogPreferenceKey = (typeof PREFERENCE_CATALOG)[number]['key'];

const BY_KEY: ReadonlyMap<string, PreferenceCatalogEntry> = new Map(
  PREFERENCE_CATALOG.map((entry) => [entry.key, entry]),
);

/** The catalog entry for `key`, or undefined for an unknown key. */
export function preferenceEntry(key: string): PreferenceCatalogEntry | undefined {
  return BY_KEY.get(key);
}

type EnumEntry = Extract<(typeof PREFERENCE_CATALOG)[number], { readonly kind: 'enum' }>;

/** A key whose value is one of a fixed set. */
export type EnumPreferenceKey = EnumEntry['key'];

/** The allowed values of the enum preference `K`. */
export type PreferenceValueOf<K extends EnumPreferenceKey> = Extract<
  EnumEntry,
  { readonly key: K }
>['values'][number]['value'];

/**
 * The allowed values of an enum preference, as a non-empty tuple for
 * `z.enum`.
 *
 * @throws {Error} when `key` has no values (never, for a typed key).
 */
export function preferenceValues<K extends EnumPreferenceKey>(
  key: K,
): [PreferenceValueOf<K>, ...PreferenceValueOf<K>[]] {
  const values = BY_KEY.get(key)?.values?.map((value) => value.value) ?? [];
  if (values.length === 0) throw new Error(`${key} is not an enum preference`);
  return values as [PreferenceValueOf<K>, ...PreferenceValueOf<K>[]];
}
