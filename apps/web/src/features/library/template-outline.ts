/**
 * A template's Outline in words (FEAT-073 TASK-010, Interface Study 02
 * `Library-templates`): each slot's heading path, kind, constraint words and
 * guidance, read from `yantra template show --json`.
 *
 * - `max_words=60` reads "Up to 60 words"; `min=3, max=8` on a table reads
 *   "3 to 8 rows"; columns read "Columns: A, B, C"; the sources slot reads
 *   "Added by Yantra from the run’s evidence".
 * - A list slot with no maximum is flagged: a long list can crowd out the
 *   rest of the document. This is computed here, from the constraints, not
 *   by `template lint`.
 */

import type { TemplateShowResult, TemplateSlotRow } from '@yantra/protocol';

/** The constraints a slot may declare (`TemplateSlotConstraints`). */
interface Constraints {
  readonly minChars?: number;
  readonly maxChars?: number;
  readonly minWords?: number;
  readonly maxWords?: number;
  readonly min?: number;
  readonly max?: number;
}

/** One slot as the Outline shows it. */
export interface OutlineSlot {
  readonly key: string;
  readonly heading: string;
  readonly kind: string;
  readonly detail: string;
  readonly guidance: string | null;
  /** A list slot with no maximum. */
  readonly unbounded: boolean;
}

/** What the sources slot says. */
export const SOURCES_WORDS = 'Added by Yantra from the run’s evidence';

/** How `template show` names a slot under no heading. */
const DOCUMENT_ROOT = '(document root)';

/** What a slot with no constraints says. */
export const FREE_WORDS = 'Written by the model';

function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** The constraints of a slot, keeping only the numeric bounds the grammar declares. */
export function constraintsOf(slot: Pick<TemplateSlotRow, 'constraints'>): Constraints {
  const raw =
    slot.constraints !== null && typeof slot.constraints === 'object'
      ? (slot.constraints as Record<string, unknown>)
      : {};
  const keys = ['minChars', 'maxChars', 'minWords', 'maxWords', 'min', 'max'] as const;
  const out: Record<string, number> = {};
  for (const key of keys) {
    const value = numberOrUndefined(raw[key]);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** The columns of a table slot, or an empty list. */
export function columnsOf(slot: Pick<TemplateSlotRow, 'columns'>): readonly string[] {
  return Array.isArray(slot.columns)
    ? slot.columns.filter((column): column is string => typeof column === 'string')
    : [];
}

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

/** "3 to 8 rows", "exactly 3 rows", "at least 1 row", "up to 5 rows", or null. */
function rangeWords(
  min: number | undefined,
  max: number | undefined,
  one: string,
  many: string,
): string | null {
  if (min !== undefined && max !== undefined) {
    if (min === max) return `exactly ${String(min)} ${plural(min, one, many)}`;
    return `${String(min)} to ${String(max)} ${many}`;
  }
  if (min !== undefined) return `at least ${String(min)} ${plural(min, one, many)}`;
  if (max !== undefined) return `up to ${String(max)} ${plural(max, one, many)}`;
  return null;
}

function capitalized(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

/** The constraint words of one slot (see the module comment). */
export function slotDetail(
  slot: Pick<TemplateSlotRow, 'key' | 'kind' | 'constraints' | 'columns'>,
): string {
  if (slot.kind === 'sources') return SOURCES_WORDS;
  const c = constraintsOf(slot);
  const parts: string[] = [];
  if (slot.kind === 'table') {
    const columns = columnsOf(slot);
    if (columns.length > 0) parts.push(`Columns: ${columns.join(', ')}`);
    const rows = rangeWords(c.min, c.max, 'row', 'rows');
    if (rows !== null) parts.push(rows);
  } else if (slot.kind === 'list') {
    parts.push(rangeWords(c.min, c.max, 'item', 'items') ?? 'any number of items');
  } else {
    const words = rangeWords(c.minWords, c.maxWords, 'word', 'words');
    if (words !== null) parts.push(words);
    const characters = rangeWords(c.minChars, c.maxChars, 'character', 'characters');
    if (characters !== null) parts.push(characters);
  }
  if (parts.length === 0) return FREE_WORDS;
  return parts.map((part, index) => (index === 0 ? capitalized(part) : part)).join(' · ');
}

/** Whether a slot is a list with no maximum. */
export function isUnboundedList(slot: Pick<TemplateSlotRow, 'kind' | 'constraints'>): boolean {
  return slot.kind === 'list' && constraintsOf(slot).max === undefined;
}

/** The slot's heading path, "Comparison › Prices", or its key when it sits under no heading. */
export function slotHeading(slot: Pick<TemplateSlotRow, 'key' | 'heading'>): string {
  const path = slot.heading
    .split(' > ')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && part !== DOCUMENT_ROOT);
  if (path.length > 0) return path.join(' › ');
  return capitalized(slot.key.replaceAll('_', ' '));
}

/** Every slot of a template, as the Outline shows it. */
export function outlineSlots(slots: readonly TemplateSlotRow[]): readonly OutlineSlot[] {
  return slots.map((slot) => ({
    key: slot.key,
    heading: slotHeading(slot),
    kind: slot.kind,
    detail: slotDetail(slot),
    guidance: slot.guidance === null || slot.guidance.trim() === '' ? null : slot.guidance,
    unbounded: isUnboundedList(slot),
  }));
}

/** The whole-document guidance line. */
export function documentGuidance(template: TemplateShowResult['template']): string {
  const guidance = template.guidance?.trim() ?? '';
  return guidance === '' ? 'No whole-document guidance.' : `Whole document: ${guidance}`;
}

/** The note for an unbounded list slot: what is wrong, then what to do. */
export function unboundedNote(slot: OutlineSlot): {
  readonly title: string;
  readonly advice: string;
} {
  return {
    title: `“${slot.heading}” has no upper limit.`,
    advice:
      'A long list can crowd out the rest of the document. Add a maximum, for example 8 items.',
  };
}
