import { useQuery } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import type { DoctorResult } from '@yantra/protocol';
import { useId, type ReactNode } from 'react';

import { useRpc } from '../../host/app-rpc.js';
import { hasFailures, healthCounts } from '../../surfaces/health/health-model.js';
import { locate, type NavGroup, type NavSection } from '../navigation.js';

/** The page column (Interface Study 01): 1272px wide at most, centred. */
const COLUMN = 'mx-auto w-full max-w-318 px-6 pt-9 pb-18';

/** A Library tab: the top bar's active rule, an Ion underline plus semibold ink. */
export const TAB =
  'inline-flex h-10 items-center gap-2 text-body font-medium text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent aria-[current=page]:font-semibold aria-[current=page]:text-ink aria-[current=page]:current-underline';

/** A Settings menu item: active is a 2px Ion left bar on the surface tone, semibold. */
export const MENU_LINK =
  'flex items-center gap-2 rounded-control px-3 py-1.5 text-body text-ink-2 hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-accent aria-[current=page]:bg-surface aria-[current=page]:font-semibold aria-[current=page]:text-ink aria-[current=page]:current-bar';

/** What each tabbed section is for, under its heading. */
const SECTION_DESCRIPTIONS: Readonly<Partial<Record<NavSection['id'], string>>> = {
  library: 'What you have saved to run again: workflows, templates and schedules.',
};

function currentPage(pathname: string, path: string): { 'aria-current'?: 'page' } {
  return pathname === path ? { 'aria-current': 'page' } : {};
}

/** Library: the section's heading and sentence over a row of tabs. */
function Tabs({
  section,
  pathname,
}: {
  readonly section: NavSection;
  readonly pathname: string;
}): ReactNode {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="type-headline text-ink">{section.label}</h1>
        {SECTION_DESCRIPTIONS[section.id] === undefined ? null : (
          <p className="text-ink-2">{SECTION_DESCRIPTIONS[section.id]}</p>
        )}
      </div>
      <nav aria-label={section.label} className="flex flex-wrap gap-7 border-b border-rule">
        {section.groups.flatMap((group) =>
          group.links.map((link) => (
            <Link
              key={link.path}
              to={link.path}
              className={TAB}
              activeProps={{}}
              {...currentPage(pathname, link.path)}
            >
              {link.label}
            </Link>
          )),
        )}
      </nav>
    </div>
  );
}

/**
 * A Crimson square beside Health when any `yantra doctor` check fails
 * (FEAT-073 TASK-013). It reads the same cached doctor result Health shows.
 */
function HealthMarker(): ReactNode {
  const rpc = useRpc();
  const doctor = useQuery({
    queryKey: ['health', 'doctor'],
    queryFn: () => rpc.request<DoctorResult>('read.doctor', { refresh: false }),
    staleTime: 60_000,
    retry: false,
  });
  if (doctor.data === undefined || !hasFailures(doctor.data.checks)) return null;
  const failing = healthCounts(doctor.data.checks).fail;
  return (
    <span
      data-part="health-marker"
      role="img"
      aria-label={`${String(failing)} to fix`}
      className="ml-auto size-2 bg-signal-failed"
    />
  );
}

function MenuGroup({
  group,
  pathname,
}: {
  readonly group: NavGroup;
  readonly pathname: string;
}): ReactNode {
  const labelId = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <p id={labelId} className="type-label px-3 text-ink-3">
        {group.label}
      </p>
      <ul aria-labelledby={labelId} className="flex flex-col gap-0.5">
        {group.links.map((link) => (
          <li key={link.path}>
            <Link
              to={link.path}
              className={MENU_LINK}
              activeProps={{}}
              {...currentPage(pathname, link.path)}
            >
              {link.label}
              {link.path === '/health' ? <HealthMarker /> : null}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Frames the routed page for its section: the live cockpit gets the whole
 * window, Library pages sit under their tabs, Settings pages beside the
 * grouped menu (which stacks above the page on a narrow window), and every
 * other page in the centred column.
 */
export function SectionFrame({ children }: { readonly children: ReactNode }): ReactNode {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const location = locate(pathname);
  const section = location?.section;
  switch (section?.layout) {
    case 'full':
      return <div className="px-6 py-8">{children}</div>;
    case 'tabs':
      return (
        <div className={`${COLUMN} flex flex-col gap-7`}>
          <Tabs section={section} pathname={pathname} />
          {children}
        </div>
      );
    case 'side-menu':
      return (
        <div className={`${COLUMN} flex flex-wrap items-start gap-x-12 gap-y-8`}>
          <nav aria-label={section.label} className="flex flex-[1_1_12.5rem] flex-col gap-5">
            {section.groups.map((group) => (
              <MenuGroup key={group.label} group={group} pathname={pathname} />
            ))}
          </nav>
          <div className="min-w-0 flex-[999_1_35rem]">{children}</div>
        </div>
      );
    default:
      return <div className={COLUMN}>{children}</div>;
  }
}
