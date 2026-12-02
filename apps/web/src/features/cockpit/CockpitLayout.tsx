/**
 * The cockpit's frame (FEAT-067 TASK-002): four glass panels floating over
 * the live browser, which fills the frame (FEAT-069; the Mission concept in
 * `ui_brainstorm.md`, review REV-003).
 *
 * - The frame has a fixed height. The backdrop (the live browser view) fills
 *   all of it; the panels float at its edges as Interface Study 02
 *   `Mission-running` draws them (FEAT-073): the status strip 12px in across
 *   the top, **Understood** at the left (300px, as tall as its content),
 *   **Engine** at the right (380px, from the strip to the command bar), and
 *   the **Command** bar centred at the bottom (at most 680px). The status
 *   banner sits between the rails under the strip. The centre is left clear
 *   (`data-slot="viewport-window"`) so the page the run is acting on stays
 *   visible. Rails scroll on their own.
 * - Below the `lg` breakpoint there is no room for rails beside the page, so
 *   the browser view is an in-flow, fixed-height viewport under the top bar
 *   and the panels stack under it.
 * - Drshya rule: glass for the frame and controls, paper for content. Where
 *   text runs, it sits on a solid surface inside the glass panel, so it never
 *   depends on what shows through.
 * - The backdrop is decorative and hidden from assistive technology; the
 *   Engine panel carries its text alternative.
 */

import type { ReactNode } from 'react';

export interface CockpitLayoutProps {
  readonly topBar: ReactNode;
  /** The displayed-state banner (TASK-005), under the top bar. */
  readonly status?: ReactNode;
  readonly understood: ReactNode;
  readonly engine: ReactNode;
  readonly command: ReactNode;
  /** Decorative; FEAT-069 renders the live browser view here. */
  readonly backdrop?: ReactNode;
  /** The polite live region (TASK-006). */
  readonly announcer?: ReactNode;
  /** `solid` once the live view went over budget (FEAT-069): a runtime override. */
  readonly surfaces?: 'solid';
}

function Panel({
  id,
  title,
  titleHidden = false,
  className,
  plateClassName,
  children,
}: {
  readonly id: string;
  readonly title: string;
  /** Keeps the heading for assistive technology only (the command bar). */
  readonly titleHidden?: boolean;
  readonly className?: string;
  readonly plateClassName?: string;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <section
      aria-labelledby={`cockpit-${id}`}
      data-panel={id}
      className={`glass flex min-h-0 min-w-0 flex-col rounded-frame p-2.5 ${titleHidden ? 'gap-0' : 'gap-2'} ${className ?? ''}`}
    >
      <h2
        id={`cockpit-${id}`}
        className={titleHidden ? 'sr-only' : 'type-label px-1 pt-0.5 text-ink-2'}
      >
        {title}
      </h2>
      {/* Focusable so a keyboard user can scroll a panel that overflows (WCAG 2.1.1). */}
      <div
        tabIndex={0}
        role="group"
        aria-labelledby={`cockpit-${id}`}
        className={`flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto rounded-control bg-surface p-3 focus-visible:outline-2 focus-visible:outline-accent ${plateClassName ?? ''}`}
      >
        {children}
      </div>
    </section>
  );
}

/**
 * Where the panels sit from `lg` up (Interface Study 02 `Mission-running`),
 * as offsets from the frame's edges: the status strip 12px in, the rails
 * between the strip and the command bar, Understood 300px wide and Engine
 * 380px, the command bar centred and at most 680px wide.
 */
export const COCKPIT_GEOMETRY = {
  inset: '0.75rem',
  railsTop: '4.625rem',
  railsBottom: '6.75rem',
  understoodWidth: '300px',
  engineWidth: '380px',
  commandMaxWidth: '680px',
} as const;

/** See the module comment. */
export function CockpitLayout({
  topBar,
  status,
  understood,
  engine,
  command,
  backdrop,
  announcer,
  surfaces,
}: CockpitLayoutProps): ReactNode {
  return (
    <div
      data-part="cockpit"
      {...(surfaces === undefined ? {} : { 'data-surfaces': surfaces })}
      className="relative isolate flex flex-col gap-4 overflow-hidden rounded-frame bg-sunken p-4 lg:block lg:h-[calc(100dvh-8rem)] lg:min-h-[36rem] lg:p-0"
    >
      {/* Full-bleed behind the panels from lg up; below it, an in-flow viewport under the strip. */}
      <div
        aria-hidden="true"
        data-slot="backdrop"
        className="order-2 h-64 overflow-hidden rounded-control lg:absolute lg:inset-0 lg:-z-10 lg:h-auto lg:rounded-none"
      >
        {backdrop}
      </div>
      {/* The status strip, across the top. */}
      <div
        data-panel="top-bar"
        className="glass order-1 shrink-0 rounded-frame px-3.5 py-2 lg:absolute lg:inset-x-3 lg:top-3"
      >
        {topBar}
      </div>
      {status === undefined ? null : (
        <div
          data-part="cockpit-status"
          className="order-1 shrink-0 lg:absolute lg:top-[4.625rem] lg:right-[calc(380px+1.5rem)] lg:left-[calc(300px+1.5rem)] lg:z-10"
        >
          {status}
        </div>
      )}
      <div
        data-part="cockpit-middle"
        className="pointer-events-none order-3 grid gap-4 lg:absolute lg:inset-x-3 lg:top-[4.625rem] lg:bottom-[6.75rem] lg:grid-cols-[300px_minmax(0,1fr)_380px] lg:gap-3"
      >
        {/* Understood: as tall as its content, up to the space it has, then it scrolls. */}
        <Panel
          id="understood"
          title="Understood"
          className="pointer-events-auto lg:max-h-full lg:self-start"
        >
          {understood}
        </Panel>
        {/* The page the run is acting on shows through here; nothing covers it. */}
        <div
          aria-hidden="true"
          data-slot="viewport-window"
          className="pointer-events-none hidden lg:block"
        />
        {/* Engine: from the strip down to the command bar. */}
        <Panel
          id="engine"
          title="Engine"
          className="pointer-events-auto lg:h-full lg:max-h-full"
          plateClassName="lg:flex-1"
        >
          {engine}
        </Panel>
      </div>
      <Panel
        id="command"
        title="Command"
        titleHidden
        className="order-4 shrink-0 lg:absolute lg:bottom-3 lg:left-1/2 lg:max-h-48 lg:w-[min(680px,calc(100%-1.5rem))] lg:-translate-x-1/2"
        plateClassName="p-1.5"
      >
        {command}
      </Panel>
      {announcer}
    </div>
  );
}
