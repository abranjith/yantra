/**
 * The goal bar (FEAT-073 TASK-003, Interface Study 02 `Main`): one surface
 * holding what to do, how (the mode switch), the Options button and Start.
 *
 * - The goal is one multiline field in the lead size, its label read to
 *   assistive technology only; Run mode puts the workflow picker and its
 *   params in its place.
 * - `Ctrl+Enter` (`⌘+Enter` on a Mac) anywhere in the bar submits through the
 *   composer's single `press()` path, which ignores a second press while one
 *   is in flight.
 * - Beside the mode switch, the model chip says which model the run will use
 *   (FEAT-074); a problem with its flags shows under the bar.
 * - Under the bar, one plain sentence says what the mode does.
 */

import { Button, Icon } from '@yantra/ui';
import type { KeyboardEvent, ReactNode } from 'react';

import { browserPlatform } from '../cockpit/cli-twin.js';

import type { ComposerPath } from './composer-model.js';
import { ModeSwitch, type ModeOption } from './ModeSwitch.js';
import { OPTIONS_BUTTON_ID, OPTIONS_DRAWER_ID } from './OptionsDrawer.js';

/** What each mode does, in one plain sentence (Interface Study 02). */
export const MODE_HINTS: Readonly<Record<ComposerPath, string>> = {
  ask: 'A quick answer from a few web sources, returned as a Brief with citations.',
  research: 'Deep, multi-hop research on a topic, returned as a long-form Brief.',
  do: 'An agent works in the browser until the goal is met, and asks you before anything it cannot undo.',
  run: 'Replays a saved workflow exactly, with no model.',
  resume: 'Continues a stopped run from where it stopped.',
};

/** The example goal each mode's empty field shows. */
export const MODE_PLACEHOLDERS: Readonly<Record<ComposerPath, string>> = {
  ask: 'How long is the warranty on the Orbit Urban LT battery?',
  research: 'Compare commuter e-bikes under $2,500 with hydraulic brakes and a removable battery',
  do: 'Renew every library book that is due this week',
  run: '',
  resume: 'The run to continue',
};

/** The submit shortcut as this computer spells it. */
export function submitKeyLabel(
  platform: string = browserPlatform(typeof navigator === 'undefined' ? {} : navigator),
): string {
  return platform === 'darwin' ? '⌘ ↵' : 'Ctrl ↵';
}

/** Whether a key press is the submit shortcut (`Ctrl+Enter` or `⌘+Enter`). */
export function isSubmitShortcut(event: {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
}): boolean {
  return event.key === 'Enter' && (event.ctrlKey || event.metaKey);
}

export interface GoalBarProps {
  readonly modes: readonly ModeOption[];
  readonly path: ComposerPath;
  readonly onPathChange: (path: ComposerPath) => void;
  /** The goal field, or Run's workflow picker and params. */
  readonly children: ReactNode;
  /** Options set for this run only. */
  readonly changedCount: number;
  readonly optionsOpen: boolean;
  readonly onOptions: () => void;
  /** Start; the composer decides whether it may. */
  readonly onStart: () => void;
  readonly busy: boolean;
  readonly startDisabled: boolean;
  /** The model chip (FEAT-074), beside the mode switch; absent in Run and Resume. */
  readonly modelChoice?: ReactNode;
  /**
   * A problem with the model choice's flags, shown under the bar: those flags
   * have no drawer row to carry it.
   */
  readonly modelError?: string | undefined;
}

/** See the module comment. */
export function GoalBar({
  modes,
  path,
  onPathChange,
  children,
  changedCount,
  optionsOpen,
  onOptions,
  onStart,
  busy,
  startDisabled,
  modelChoice,
  modelError,
}: GoalBarProps): ReactNode {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (!isSubmitShortcut(event)) return;
    event.preventDefault();
    onStart();
  };
  const label = modes.find((mode) => mode.path === path)?.label ?? path;
  return (
    <div className="flex flex-col gap-3.5">
      <div
        data-part="goal-bar"
        onKeyDown={onKeyDown}
        className="flex flex-col rounded-frame border border-rule-strong bg-surface shadow-glass focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent"
      >
        <div className={path === 'run' ? 'flex flex-col gap-3 px-5 pt-4.5 pb-2.5' : ''}>
          {children}
        </div>
        <div className="flex flex-wrap items-center gap-2.5 pt-2 ps-3.5 pe-3 pb-3">
          <ModeSwitch modes={modes} value={path} onChange={onPathChange} />
          {modelChoice}
          <div className="flex-1" />
          <Button
            id={OPTIONS_BUTTON_ID}
            variant="secondary"
            size="sm"
            aria-expanded={optionsOpen}
            aria-controls={OPTIONS_DRAWER_ID}
            onPress={onOptions}
          >
            <Icon name="nav.settings" size={16} />
            {changedCount > 0 ? `Options · ${String(changedCount)} changed` : 'Options'}
          </Button>
          <Button
            type="submit"
            variant="primary"
            isDisabled={startDisabled || busy}
            isPending={busy}
            aria-keyshortcuts="Control+Enter Meta+Enter"
          >
            {busy ? 'Starting…' : 'Start'}
            <kbd
              aria-hidden="true"
              className="rounded-chip bg-ink/12 px-1.25 type-engine text-micro font-medium"
            >
              {submitKeyLabel()}
            </kbd>
          </Button>
        </div>
      </div>
      {modelError === undefined ? null : (
        <p
          role="alert"
          data-part="model-error"
          className="px-1 text-caption text-signal-failed-ink"
        >
          {modelError}
        </p>
      )}
      <p data-part="mode-hint" className="px-1 text-caption text-ink-2">
        <span className="font-semibold text-ink">{label}</span> · {MODE_HINTS[path]}
      </p>
    </div>
  );
}
