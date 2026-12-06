import { useState, type Key, type ReactNode } from 'react';

import { cn } from '../lib/cn.js';
import { Button } from '../primitives/Button.js';
import { Select } from '../primitives/Select.js';

/**
 * CliTwin (FEAT-067): the exact `yantra` command this screen runs, for the
 * user's shell, with Copy (memory -> General: CLI ↔ app parity).
 *
 * - The caller formats the command for each shell (FEAT-062
 *   `formatInvocation`); the instrument only displays. A shell that cannot
 *   carry the command (cmd and a line break, say) shows why in words, and
 *   Copy is off for it.
 * - The shell choice starts at the host's own shell (PowerShell on Windows).
 * - Copy writes the exact text through the Clipboard API and tells the caller,
 *   which confirms politely (a toast); the instrument itself is not a live
 *   region, so the cockpit keeps one.
 */

/** A shell a command can be copied for (FEAT-062 `Shell`). */
export type TwinShell = 'posix' | 'powershell' | 'cmd';

/** One shell's rendering: the command, or why it cannot be shown. */
export type TwinFormat = { readonly text: string } | { readonly unavailable: string };

/** The shell names people know. */
export const TWIN_SHELL_LABELS: Readonly<Record<TwinShell, string>> = {
  posix: 'bash / zsh',
  powershell: 'PowerShell',
  cmd: 'Command Prompt (cmd)',
};

const SHELLS: readonly TwinShell[] = ['posix', 'powershell', 'cmd'];

export interface CliTwinProps {
  readonly formatted: Readonly<Record<TwinShell, TwinFormat>>;
  readonly defaultShell: TwinShell;
  /** What the command is, e.g. "In a terminal". */
  readonly label?: string;
  /** A qualifier such as "Reconstructed" for a command rebuilt from old records. */
  readonly badge?: string;
  readonly onCopied?: (text: string, shell: TwinShell) => void;
  readonly onCopyFailed?: (shell: TwinShell) => void;
  /**
   * `panel` (default): label and shell choice over the command. `bar`: one
   * compact row, a terminal glyph, the command and Copy (Interface Study 02),
   * for the host's own shell.
   */
  readonly variant?: 'panel' | 'bar';
  /**
   * Draws the command: `text` with changed flags highlighted, or followed by a
   * dimmed placeholder operand. Copy always copies `text` itself.
   */
  readonly renderCommand?: (text: string) => ReactNode;
  /** Copy off, for a command that is not complete yet (a placeholder operand). */
  readonly isCopyDisabled?: boolean;
  /** In the bar: a compact shell choice before the command (the cockpit). */
  readonly showShellChoice?: boolean;
  readonly className?: string;
}

/** See the module comment. */
export function CliTwin({
  formatted,
  defaultShell,
  label = 'In a terminal',
  badge,
  onCopied,
  onCopyFailed,
  variant = 'panel',
  renderCommand,
  isCopyDisabled = false,
  showShellChoice = false,
  className,
}: CliTwinProps): ReactNode {
  const [shell, setShell] = useState<TwinShell>(defaultShell);
  const current = formatted[shell];
  const text = 'text' in current ? current.text : null;
  const copy = (): void => {
    if (text === null || isCopyDisabled) return;
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (clipboard === undefined) {
      onCopyFailed?.(shell);
      return;
    }
    clipboard.writeText(text).then(
      () => onCopied?.(text, shell),
      () => onCopyFailed?.(shell),
    );
  };
  if (variant === 'bar') {
    return (
      <div
        role="group"
        aria-label={label}
        data-instrument="cli-twin"
        data-variant="bar"
        data-shell={shell}
        className={cn(
          'flex min-w-0 items-center gap-2.5 rounded-control border border-rule bg-sunken py-1.5 ps-3 pe-1.5',
          className,
        )}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="size-3.5 shrink-0 text-ink-3"
        >
          <polyline points="4 17 10 11 4 5" />
          <line x1="12" x2="20" y1="19" y2="19" />
        </svg>
        {showShellChoice ? (
          <Select
            label="Shell"
            labelHidden
            size="sm"
            className="w-32 shrink-0"
            options={SHELLS.map((id) => ({ id, label: TWIN_SHELL_LABELS[id] }))}
            selectedKey={shell}
            onSelectionChange={(key: Key | null) => {
              if (key === 'posix' || key === 'powershell' || key === 'cmd') setShell(key);
            }}
          />
        ) : null}
        {badge === undefined ? null : (
          <span className="shrink-0 rounded-chip border border-rule px-1.5 py-0.5 text-micro text-ink-2">
            {badge}
          </span>
        )}
        {text === null ? (
          <p
            className="min-w-0 flex-1 text-caption text-signal-partial-ink"
            data-part="unavailable"
          >
            {'unavailable' in current ? current.unavailable : ''}
          </p>
        ) : (
          <code
            data-part="command"
            className="type-engine min-w-0 flex-1 truncate text-caption whitespace-pre text-ink"
          >
            {renderCommand === undefined ? text : renderCommand(text)}
          </code>
        )}
        <Button
          size="sm"
          variant="secondary"
          icon="action.copy"
          isDisabled={text === null || isCopyDisabled}
          onPress={copy}
        >
          Copy
        </Button>
      </div>
    );
  }
  return (
    <div
      data-instrument="cli-twin"
      data-shell={shell}
      className={cn('flex flex-col gap-2', className)}
    >
      <div className="flex flex-wrap items-end gap-3">
        <span className="type-label text-ink-2">
          {label}
          {badge === undefined ? null : (
            <span className="ml-2 rounded-chip border border-rule px-1.5 py-0.5 text-caption text-ink-2">
              {badge}
            </span>
          )}
        </span>
        <Select
          label="Shell"
          className="w-56"
          options={SHELLS.map((id) => ({ id, label: TWIN_SHELL_LABELS[id] }))}
          selectedKey={shell}
          onSelectionChange={(key: Key | null) => {
            if (key === 'posix' || key === 'powershell' || key === 'cmd') setShell(key);
          }}
        />
      </div>
      <div className="flex items-start gap-2">
        {text === null ? (
          <p className="flex-1 text-signal-partial-ink" data-part="unavailable">
            {'unavailable' in current ? current.unavailable : ''}
          </p>
        ) : (
          <code
            data-part="command"
            className="type-engine min-w-0 flex-1 rounded-chip bg-sunken px-2 py-1 break-all whitespace-pre-wrap text-ink"
          >
            {renderCommand === undefined ? text : renderCommand(text)}
          </code>
        )}
        <Button
          size="sm"
          variant="secondary"
          icon="action.copy"
          isDisabled={text === null || isCopyDisabled}
          onPress={copy}
        >
          Copy
        </Button>
      </div>
    </div>
  );
}
