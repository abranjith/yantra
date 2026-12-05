/**
 * The frame every Inbox card shares (Interface Study 02 `Inbox`, FEAT-073
 * TASK-008): an eyebrow with a Rani square dot and the kind in words, the run
 * and when on one line (marked `data-volatile`), the heading, then the body.
 * Only a live consent is framed in Rani.
 */

import type { InboxItem } from '@yantra/protocol';
import { cn } from '@yantra/ui';
import { useId, type ReactNode } from 'react';

import { KIND_WORDS } from './inbox-model.js';

export interface InboxCardFrameProps {
  readonly item: InboxItem;
  readonly heading: string;
  /** Framed in Rani: a live run is waiting on this answer. */
  readonly live?: boolean;
  /** When, or how long it has waited; changes with time. */
  readonly meta?: string;
  /** The run (or queued command) the card is about. */
  readonly run?: ReactNode;
  readonly children: ReactNode;
}

/** See the module comment. */
export function InboxCardFrame({
  item,
  heading,
  live = false,
  meta,
  run,
  children,
}: InboxCardFrameProps): ReactNode {
  const headingId = useId();
  return (
    <article
      aria-labelledby={headingId}
      data-kind={item.kind}
      data-item={item.item_id}
      className={cn(
        'flex flex-col gap-3 rounded-frame border bg-surface p-5',
        live ? 'border-signal-needs-you ring-1 ring-signal-needs-you' : 'border-rule',
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex items-center gap-2 type-label text-signal-needs-you-ink">
          <span aria-hidden="true" className="size-2 bg-signal-needs-you" />
          {KIND_WORDS[item.kind]}
        </span>
        {run ?? null}
        {meta === undefined ? null : (
          <span data-volatile="" className="ms-auto type-engine text-caption text-ink-2">
            {meta}
          </span>
        )}
      </div>
      <h3 id={headingId} className="type-section text-ink">
        {heading}
      </h3>
      {children}
    </article>
  );
}
