/**
 * `~/.yantra/profile.yaml` — the human-editable personal defaults file.
 *
 * This is the `user` layer of the preference system: durable, inspectable, and
 * owned by the user (local-first, memory §General). It is Zod-validated on load
 * — a malformed profile is an exit-1 validation error with field context, never
 * a silent reset. The machine-managed `learned` signals live in the SQLite
 * `preferences` table; {@link SqlitePreferenceStore} merges the two layers.
 *
 * The `context` block is the user's control surface over which *sensitive*
 * facts and capture capabilities the engine may expose to a model. Location
 * defaults to allowed for compatibility; screenshots default to denied because
 * they send raw, unmasked pixels to the model provider (Vision Assist). The
 * grant governs model transmission only: a deliverable capture saved to the
 * run directory and never sent (FEAT-058) needs no grant. Date, timezone, and locale are
 * host-environment facts, not personal data, and are deliberately not grants.
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { err, ok, preferenceValues, type Result } from '@yantra/protocol';
import { z } from 'zod';

import { configDir } from '../browser/paths.js';
import { writeFileAtomic } from '../fs/atomic-write.js';
import { withResourceLock, type ResourceLockOptions } from '../locks/resource-lock.js';

import {
  AGENT_DURATION_HINT,
  AGENT_DURATION_PATTERN,
  parseAgentTurnTimeoutMs,
} from './agent-budgets.js';

/** Returns the path to `profile.yaml`. */
export function profilePath(): string {
  return join(configDir(), 'profile.yaml');
}

// Enum values come from the protocol preference catalog (FEAT-073), so the
// app's choices and `prefs set` validation cannot drift.
const searchProviderSchema = z.enum(preferenceValues('defaults.search_provider'));
const detailSchema = z.enum(preferenceValues('defaults.detail'));
const lengthSchema = z.enum(preferenceValues('defaults.length'));
const unitsSchema = z.enum(preferenceValues('locale.units'));
/** The app theme: follow the OS, or force light or dark (FEAT-065). */
const uiThemeSchema = z.enum(preferenceValues('ui.theme'));
/** The app's surfaces: translucent glass, or solid for readability (FEAT-065). */
const uiSurfacesSchema = z.enum(preferenceValues('ui.surfaces'));
const nullableAgentStringSchema = z.string().trim().min(1).nullable();
const agentDurationSchema = z
  .string()
  .regex(AGENT_DURATION_PATTERN, `expected ${AGENT_DURATION_HINT}`);

const agentTurnDurationSchema = z
  .string()
  .trim()
  .refine(
    (value) => parseAgentTurnTimeoutMs(value) !== null,
    'agent.turn_timeout must be a duration of at least 10s',
  );

/**
 * The profile.yaml schema. Every block and leaf has a default so a partial (or
 * empty) file still yields a complete, usable profile.
 */
export const profileSchema = z
  .object({
    defaults: z
      .object({
        search_provider: searchProviderSchema.default('auto'),
        detail: detailSchema.default('standard'),
        length: lengthSchema.default('medium'),
      })
      .default({}),
    locale: z
      .object({
        city: z.string().trim().min(1).nullable().default(null),
        region: z.string().nullable().default(null),
        units: unitsSchema.default('metric'),
      })
      .default({}),
    // The user's grants over sensitive ambient facts. Declared as a block, not a
    // lone flag, so a future sensitive fact is a one-line addition. The current
    // date, timezone, and locale tag are host-environment facts, not personal
    // data, so they are deliberately not grants and always reach the model.
    context: z
      .object({
        location: z.boolean().default(true),
        screenshots: z
          .boolean()
          .default(false)
          .describe('allow Vision Assist to send raw, unmasked screenshots to the model provider'),
      })
      .default({}),
    personalization: z
      .object({
        enabled: z.boolean().default(true),
        interests: z.array(z.string()).default([]),
        favorite_retailers: z.array(z.string()).default([]),
      })
      .default({}),
    agent: z
      .object({
        provider: nullableAgentStringSchema.default(null),
        model: nullableAgentStringSchema.default(null),
        thinking: nullableAgentStringSchema.default(null),
        max_duration: agentDurationSchema.default('15m'),
        max_tokens: z.number().int().positive().default(2_000_000),
        tool_timeout: agentDurationSchema.default('3m'),
        turn_timeout: agentTurnDurationSchema.default('2m'),
        tool_retries: z.number().int().nonnegative().default(3),
        confirm_timeout: agentDurationSchema.default('3m'),
        // `research` browses read-only (navigate, observe, extract) unless the
        // user turns it off; `--no-browse` overrides it for a single run.
        research_browse: z.boolean().default(true),
      })
      .default({}),
    // The Yantra app's look (FEAT-065). There is deliberately no density key.
    ui: z
      .object({
        theme: uiThemeSchema.default('system'),
        surfaces: uiSurfacesSchema.default('glass'),
      })
      .default({}),
  })
  .strict();

/** A fully-resolved profile (all defaults applied). */
export type ProfileFile = z.infer<typeof profileSchema>;

/** Returns the built-in default profile (used by `yantra init`). */
export function defaultProfile(): ProfileFile {
  return profileSchema.parse({});
}

/** The set of dotted preference keys the profile schema recognizes. */
export const KNOWN_PREFERENCE_KEYS = [
  'defaults.search_provider',
  'defaults.detail',
  'defaults.length',
  'locale.city',
  'locale.region',
  'locale.units',
  'context.location',
  'context.screenshots',
  'personalization.enabled',
  'personalization.interests',
  'personalization.favorite_retailers',
  'agent.provider',
  'agent.model',
  'agent.thinking',
  'agent.max_duration',
  'agent.max_tokens',
  'agent.tool_timeout',
  'agent.turn_timeout',
  'agent.tool_retries',
  'agent.confirm_timeout',
  'agent.research_browse',
  'ui.theme',
  'ui.surfaces',
] as const;

export type PreferenceKey = (typeof KNOWN_PREFERENCE_KEYS)[number];

/**
 * Loads and validates `profile.yaml`. A missing file yields the default
 * profile; a present-but-invalid file returns an error (the CLI maps it to
 * exit 1 with field context).
 *
 * @param path - Override path (defaults to {@link profilePath}); for tests.
 */
export async function loadProfile(
  path: string = profilePath(),
): Promise<Result<ProfileFile, string>> {
  let raw: unknown;
  try {
    const { parse } = await import('yaml');
    raw = parse(await readFile(path, 'utf8'));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      return ok(defaultProfile());
    }
    return err(`could not read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }

  const result = profileSchema.safeParse(raw ?? {});
  if (!result.success) {
    return err(
      `invalid ${path}: ${result.error.issues
        .map((issue) => `${issue.path.join('.') || '(root)'} — ${issue.message}`)
        .join('; ')}`,
    );
  }
  return ok(result.data);
}

/**
 * Atomically writes `profile.yaml` (tmp-then-rename, owner-only perms), matching
 * the workflow/manifest write convention.
 *
 * @param profile - The profile to persist.
 * @param path - Override path (defaults to {@link profilePath}).
 */
export async function saveProfile(
  profile: ProfileFile,
  path: string = profilePath(),
): Promise<void> {
  const { stringify } = await import('yaml');
  const validated = profileSchema.parse(profile);
  const contents = `# yantra profile — your personal defaults (edit freely)\n${stringify(validated)}`;
  await writeFileAtomic(path, contents, { mode: 0o600 });
}

/** Invalid existing profiles are actionable failures, never silently reset. */
export class ProfileMutationError extends Error {
  public override readonly name = 'ProfileMutationError';
}

/** Read and update the human profile under its shared process-safe lock. */
export async function mutateProfile(
  mutate: (current: ProfileFile) => ProfileFile | Promise<ProfileFile>,
  path: string = profilePath(),
  options: ResourceLockOptions = {},
): Promise<void> {
  await withResourceLock(
    { kind: 'profile' },
    async () => {
      const loaded = await loadProfile(path);
      if (!loaded.isOk) throw new ProfileMutationError(loaded.error);
      await saveProfile(await mutate(loaded.value), path);
    },
    { ...options, targetPath: path },
  );
}

/**
 * Flattens a profile into dotted `key → value` pairs (the same key space as the
 * `preferences` table), for merging into the effective view.
 */
export function flattenProfile(profile: ProfileFile): ReadonlyMap<PreferenceKey, unknown> {
  return new Map<PreferenceKey, unknown>([
    ['defaults.search_provider', profile.defaults.search_provider],
    ['defaults.detail', profile.defaults.detail],
    ['defaults.length', profile.defaults.length],
    ['locale.city', profile.locale.city],
    ['locale.region', profile.locale.region],
    ['locale.units', profile.locale.units],
    ['context.location', profile.context.location],
    ['context.screenshots', profile.context.screenshots],
    ['personalization.enabled', profile.personalization.enabled],
    ['personalization.interests', profile.personalization.interests],
    ['personalization.favorite_retailers', profile.personalization.favorite_retailers],
    ['agent.provider', profile.agent.provider],
    ['agent.model', profile.agent.model],
    ['agent.thinking', profile.agent.thinking],
    ['agent.max_duration', profile.agent.max_duration],
    ['agent.max_tokens', profile.agent.max_tokens],
    ['agent.tool_timeout', profile.agent.tool_timeout],
    ['agent.turn_timeout', profile.agent.turn_timeout],
    ['agent.tool_retries', profile.agent.tool_retries],
    ['agent.confirm_timeout', profile.agent.confirm_timeout],
    ['agent.research_browse', profile.agent.research_browse],
    ['ui.theme', profile.ui.theme],
    ['ui.surfaces', profile.ui.surfaces],
  ]);
}

/** Per-key value schema used to validate `yantra prefs set`. */
const KEY_VALUE_SCHEMAS: Record<PreferenceKey, z.ZodTypeAny> = {
  'defaults.search_provider': searchProviderSchema,
  'defaults.detail': detailSchema,
  'defaults.length': lengthSchema,
  'locale.city': z.string().trim().min(1).nullable(),
  'locale.region': z.string().nullable(),
  'locale.units': unitsSchema,
  'context.location': z.boolean(),
  'context.screenshots': z.boolean(),
  'personalization.enabled': z.boolean(),
  'personalization.interests': z.array(z.string()),
  'personalization.favorite_retailers': z.array(z.string()),
  'agent.provider': nullableAgentStringSchema,
  'agent.model': nullableAgentStringSchema,
  'agent.thinking': nullableAgentStringSchema,
  'agent.max_duration': agentDurationSchema,
  'agent.max_tokens': z.number().int().positive(),
  'agent.tool_timeout': agentDurationSchema,
  'agent.turn_timeout': agentTurnDurationSchema,
  'agent.tool_retries': z.number().int().nonnegative(),
  'agent.confirm_timeout': agentDurationSchema,
  'agent.research_browse': z.boolean(),
  'ui.theme': uiThemeSchema,
  'ui.surfaces': uiSurfacesSchema,
};

/**
 * Validates and coerces a `prefs set` value for a given key. Accepts CLI-string
 * inputs: `true/false` for booleans and comma-separated lists for arrays.
 * Rejects unknown keys with a hint listing the valid keys.
 *
 * @returns the coerced value on success, or an actionable error string.
 */
export function validatePreference(key: string, rawValue: string): Result<unknown, string> {
  if (!isKnownKey(key)) {
    return err(`unknown preference key "${key}". Valid keys: ${KNOWN_PREFERENCE_KEYS.join(', ')}`);
  }

  const coerced = coerceRawValue(key, rawValue);
  const parsed = KEY_VALUE_SCHEMAS[key].safeParse(coerced);
  if (!parsed.success) {
    return err(
      `invalid value for "${key}": ${parsed.error.issues.map((i) => i.message).join('; ')}`,
    );
  }
  return ok(parsed.data);
}

function isKnownKey(key: string): key is PreferenceKey {
  return (KNOWN_PREFERENCE_KEYS as readonly string[]).includes(key);
}

/** Coerces the CLI string into the shape the key's schema expects. */
function coerceRawValue(key: PreferenceKey, rawValue: string): unknown {
  if (
    key === 'personalization.enabled' ||
    key === 'context.location' ||
    key === 'context.screenshots' ||
    key === 'agent.research_browse'
  ) {
    if (rawValue === 'true') return true;
    if (rawValue === 'false') return false;
    return rawValue; // let the schema reject anything else
  }
  if (key === 'personalization.interests' || key === 'personalization.favorite_retailers') {
    return rawValue
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
  }
  if ((key === 'locale.region' || key === 'locale.city') && rawValue.toLowerCase() === 'null') {
    return null;
  }
  if (
    (key === 'agent.provider' || key === 'agent.model' || key === 'agent.thinking') &&
    rawValue.toLowerCase() === 'null'
  ) {
    return null;
  }
  if (key === 'agent.max_tokens' || key === 'agent.tool_retries') {
    const value = Number(rawValue);
    return Number.isSafeInteger(value) ? value : rawValue;
  }
  return rawValue;
}
