/**
 * The Mission mode switch (FEAT-073 TASK-003): Ask, Research, Do and Run as a
 * segmented radio group in the expanded uppercase mode voice. Arrow keys move
 * the choice and the group announces it; Resume joins only when a Run again
 * opened the composer on it.
 */

import { SegmentedControl } from '@yantra/ui';
import type { ReactNode } from 'react';

import type { ComposerPath } from './composer-model.js';

/** A mode the switch offers. */
export interface ModeOption {
  readonly path: ComposerPath;
  readonly label: string;
}

export interface ModeSwitchProps {
  readonly modes: readonly ModeOption[];
  readonly value: ComposerPath;
  readonly onChange: (path: ComposerPath) => void;
}

/** See the module comment. */
export function ModeSwitch({ modes, value, onChange }: ModeSwitchProps): ReactNode {
  return (
    <SegmentedControl
      aria-label="How Yantra should work"
      voice="label"
      options={modes.map((mode) => ({ id: mode.path, label: mode.label }))}
      value={value}
      onChange={(next) => {
        const mode = modes.find((candidate) => candidate.path === next);
        if (mode !== undefined) onChange(mode.path);
      }}
    />
  );
}
