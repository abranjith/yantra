/**
 * The Command bar (FEAT-067 TASK-007; Interface Study 02 `Mission-running`,
 * FEAT-073): the exact command behind this run in one compact row, copyable,
 * beside the palette's key cap.
 *
 * - A run the app launched shows its invocation.
 * - Any other run shows the command rebuilt from its records, labelled
 *   "Reconstructed" (or "Goal only") — supplied by the run's recovery read
 *   (TASK-013/014).
 * - Recovery actions (Resume, Run again) mount here once the run has ended.
 */

import type { CommandInvocation } from '@yantra/protocol';
import type { ReactNode } from 'react';

import { browserPlatform, InvocationTwin } from './cli-twin.js';

/** The palette shortcut as this computer spells it. */
function paletteKeyLabel(): string {
  return browserPlatform(typeof navigator === 'undefined' ? {} : navigator) === 'darwin'
    ? '⌘K'
    : 'Ctrl K';
}

export interface CommandPanelProps {
  /** What the app launched, when it did. */
  readonly invocation: CommandInvocation | null;
  /** A command rebuilt from the run's records, when there is no invocation. */
  readonly reconstructed?: {
    readonly invocation: CommandInvocation;
    readonly badge: string;
  } | null;
  /** Resume and Run again (TASK-014), once the run has ended. */
  readonly recovery?: ReactNode;
}

/** See the module comment. */
export function CommandPanel({
  invocation,
  reconstructed = null,
  recovery,
}: CommandPanelProps): ReactNode {
  return (
    <div data-instrument="command" className="flex flex-col gap-2">
      <div className="flex min-w-0 items-center gap-2">
        {/* The palette opens the same commands by keyboard. */}
        <kbd
          aria-hidden="true"
          className="shrink-0 rounded-chip border border-b-2 border-rule-strong bg-bg px-1.5 type-engine text-micro text-ink-2"
        >
          {paletteKeyLabel()}
        </kbd>
        {invocation !== null ? (
          <InvocationTwin
            invocation={invocation}
            variant="bar"
            showShellChoice
            className="min-w-0 flex-1"
          />
        ) : reconstructed !== null ? (
          <InvocationTwin
            invocation={reconstructed.invocation}
            badge={reconstructed.badge}
            variant="bar"
            showShellChoice
            className="min-w-0 flex-1"
          />
        ) : (
          <p className="text-ink-2">
            This run was not started from the app. Its command appears here once its record is read.
          </p>
        )}
      </div>
      {recovery}
    </div>
  );
}
